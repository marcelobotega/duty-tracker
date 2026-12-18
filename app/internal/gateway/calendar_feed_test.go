package gateway

import (
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

const feedURL = "https://app.incident.io/feed.ics"

type fakeDoer struct {
	calls atomic.Int32
	do    func(*http.Request) (*http.Response, error)
}

func (f *fakeDoer) Do(request *http.Request) (*http.Response, error) {
	f.calls.Add(1)

	return f.do(request)
}

func response(status int, body io.ReadCloser, headers map[string]string) *http.Response {
	header := http.Header{}
	for key, value := range headers {
		header.Set(key, value)
	}

	return &http.Response{StatusCode: status, Body: body, Header: header}
}

func bodyOf(text string) io.ReadCloser {
	return io.NopCloser(strings.NewReader(text))
}

type trackingBody struct {
	reader io.Reader
	reads  atomic.Int32
	closes atomic.Int32
}

func (b *trackingBody) Read(buffer []byte) (int, error) {
	b.reads.Add(1)

	return b.reader.Read(buffer)
}

func (b *trackingBody) Close() error {
	b.closes.Add(1)

	return nil
}

type blockingBody struct {
	closed chan struct{}
	once   sync.Once
}

func newBlockingBody() *blockingBody {
	return &blockingBody{closed: make(chan struct{})}
}

func (b *blockingBody) Read([]byte) (int, error) {
	<-b.closed

	return 0, io.EOF
}

func (b *blockingBody) Close() error {
	b.once.Do(func() { close(b.closed) })

	return nil
}

func refusalCode(t *testing.T, err error) string {
	t.Helper()

	if err == nil {
		t.Fatal("err = nil, want *domain.AppError")
	}
	var appErr *domain.AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %T (%v), want *domain.AppError", err, err)
	}

	return appErr.Code
}

func TestHTTPCalendarFeedGateway(t *testing.T) {
	t.Run("keeps the production limits and refuses redirects in the client", func(t *testing.T) {
		if MaxBodyBytes != 1024*1024 {
			t.Errorf("MaxBodyBytes = %d", MaxBodyBytes)
		}
		if ConnectTimeout != 5*time.Second || ReadTimeout != 10*time.Second {
			t.Errorf("timeouts = %v/%v", ConnectTimeout, ReadTimeout)
		}
		gateway := NewHTTPCalendarFeedGateway()
		client, ok := gateway.client.(*http.Client)
		if !ok {
			t.Fatalf("client = %T, want *http.Client", gateway.client)
		}
		request, _ := http.NewRequest(http.MethodGet, feedURL, nil)
		if err := client.CheckRedirect(request, nil); !errors.Is(err, http.ErrUseLastResponse) {
			t.Errorf("CheckRedirect = %v, want ErrUseLastResponse", err)
		}
	})

	t.Run("answers the body of the upstream response", func(t *testing.T) {
		doer := &fakeDoer{do: func(request *http.Request) (*http.Response, error) {
			if request.Method != http.MethodGet {
				t.Errorf("method = %s, want GET", request.Method)
			}

			return response(200, bodyOf("BEGIN:VCALENDAR"), nil), nil
		}}
		feed := newHTTPCalendarFeedGateway(doer)

		got, err := feed.Fetch(feedURL)
		if err != nil {
			t.Fatal(err)
		}
		if got != "BEGIN:VCALENDAR" {
			t.Errorf("body = %q", got)
		}
	})

	t.Run("refuses an invalid URL before it makes a request", func(t *testing.T) {
		doer := &fakeDoer{do: func(*http.Request) (*http.Response, error) {
			return response(200, bodyOf("unused"), nil), nil
		}}
		feed := newHTTPCalendarFeedGateway(doer)

		_, err := feed.Fetch("http://app.incident.io/feed.ics")
		if code := refusalCode(t, err); code != "INVALID_CALENDAR_FEED_URL" {
			t.Errorf("code = %q", code)
		}
		if doer.calls.Load() != 0 {
			t.Errorf("calls = %d, want none", doer.calls.Load())
		}
	})

	t.Run("never follows a redirect, and reports it as a fetch failure", func(t *testing.T) {
		body := &trackingBody{reader: strings.NewReader("unread")}
		doer := &fakeDoer{do: func(*http.Request) (*http.Response, error) {
			return response(302, body, map[string]string{"Location": "https://127.0.0.1/feed.ics"}), nil
		}}
		feed := newHTTPCalendarFeedGateway(doer)

		_, err := feed.Fetch(feedURL)
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "CALENDAR_FEED_FETCH" ||
			appErr.Message != "Calendar feed redirects are not allowed" {
			t.Fatalf("err = %v", err)
		}
		if body.closes.Load() != 1 {
			t.Errorf("body closes = %d, want 1", body.closes.Load())
		}
	})

	for _, status := range []int{401, 403, 404} {
		t.Run("reports upstream HTTP "+strconv.Itoa(status)+" as the authentication failure", func(t *testing.T) {
			doer := &fakeDoer{do: func(*http.Request) (*http.Response, error) {
				return response(status, bodyOf(""), nil), nil
			}}
			feed := newHTTPCalendarFeedGateway(doer)

			_, err := feed.Fetch(feedURL)
			var appErr *domain.AppError
			if !errors.As(err, &appErr) {
				t.Fatalf("err = %v, want AppError", err)
			}
			if appErr.Code != "CALENDAR_FEED_AUTHENTICATION" {
				t.Errorf("code = %q", appErr.Code)
			}
			if appErr.Message != "The calendar feed URL was rejected by the upstream server. Please check the URL in your profile." {
				t.Errorf("message = %q", appErr.Message)
			}
		})
	}

	t.Run("closes a response it refuses to read, so the connection is released", func(t *testing.T) {
		body := &trackingBody{reader: strings.NewReader("unread body")}
		doer := &fakeDoer{do: func(*http.Request) (*http.Response, error) {
			return response(500, body, nil), nil
		}}
		feed := newHTTPCalendarFeedGateway(doer)

		_, _ = feed.Fetch(feedURL)

		if body.closes.Load() != 1 {
			t.Errorf("body closes = %d, want 1", body.closes.Load())
		}
		if body.reads.Load() != 0 {
			t.Errorf("body reads = %d, want 0", body.reads.Load())
		}
	})

	for _, status := range []int{400, 429, 500, 503} {
		t.Run("reports upstream HTTP "+strconv.Itoa(status)+" as a fetch failure", func(t *testing.T) {
			doer := &fakeDoer{do: func(*http.Request) (*http.Response, error) {
				return response(status, bodyOf(""), nil), nil
			}}
			feed := newHTTPCalendarFeedGateway(doer)

			_, err := feed.Fetch(feedURL)
			var appErr *domain.AppError
			if !errors.As(err, &appErr) || appErr.Code != "CALENDAR_FEED_FETCH" ||
				appErr.Message != "Calendar feed upstream returned HTTP "+strconv.Itoa(status) {
				t.Fatalf("err = %v", err)
			}
		})
	}

	t.Run("refuses a declared body larger than the cap without reading it", func(t *testing.T) {
		body := &trackingBody{reader: strings.NewReader("x")}
		doer := &fakeDoer{do: func(*http.Request) (*http.Response, error) {
			return response(200, body, map[string]string{
				"Content-Length": strconv.Itoa(MaxBodyBytes + 1),
			}), nil
		}}
		feed := newHTTPCalendarFeedGateway(doer)

		_, err := feed.Fetch(feedURL)
		var appErr *domain.AppError
		if !errors.As(err, &appErr) ||
			appErr.Message != "Calendar feed response body exceeds maximum size" {
			t.Fatalf("err = %v", err)
		}
		if body.reads.Load() != 0 {
			t.Errorf("body reads = %d, want 0", body.reads.Load())
		}
	})

	t.Run("refuses a streamed body that grows past the cap", func(t *testing.T) {
		doer := &fakeDoer{do: func(*http.Request) (*http.Response, error) {
			return response(200, bodyOf(strings.Repeat("x", MaxBodyBytes+1)), nil), nil
		}}
		feed := newHTTPCalendarFeedGateway(doer)

		_, err := feed.Fetch(feedURL)
		var appErr *domain.AppError
		if !errors.As(err, &appErr) ||
			appErr.Message != "Calendar feed response body exceeds maximum size" {
			t.Fatalf("err = %v", err)
		}
	})

	t.Run("accepts a body of exactly the cap", func(t *testing.T) {
		body := strings.Repeat("x", MaxBodyBytes)
		doer := &fakeDoer{do: func(*http.Request) (*http.Response, error) {
			return response(200, bodyOf(body), nil), nil
		}}
		feed := newHTTPCalendarFeedGateway(doer)

		got, err := feed.Fetch(feedURL)
		if err != nil {
			t.Fatal(err)
		}
		if len(got) != MaxBodyBytes {
			t.Errorf("len(body) = %d, want %d", len(got), MaxBodyBytes)
		}
	})

	t.Run("decodes invalid UTF-8 with the replacement character", func(t *testing.T) {
		doer := &fakeDoer{do: func(*http.Request) (*http.Response, error) {
			return response(200, io.NopCloser(strings.NewReader("\xffA")), nil), nil
		}}
		feed := newHTTPCalendarFeedGateway(doer)

		got, err := feed.Fetch(feedURL)
		if err != nil {
			t.Fatal(err)
		}
		if got != "\uFFFDA" {
			t.Errorf("body = %q, want replacement character then A", got)
		}
	})

	t.Run("answers an empty body for a response without one, as a 204 has", func(t *testing.T) {
		doer := &fakeDoer{do: func(*http.Request) (*http.Response, error) {
			return response(204, nil, nil), nil
		}}
		feed := newHTTPCalendarFeedGateway(doer)

		got, err := feed.Fetch(feedURL)
		if err != nil {
			t.Fatal(err)
		}
		if got != "" {
			t.Errorf("body = %q, want empty", got)
		}
	})

	t.Run("reports a network rejection as a fetch failure", func(t *testing.T) {
		doer := &fakeDoer{do: func(*http.Request) (*http.Response, error) {
			return nil, errors.New("fetch failed")
		}}
		feed := newHTTPCalendarFeedGateway(doer)

		_, err := feed.Fetch(feedURL)
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "CALENDAR_FEED_FETCH" ||
			appErr.Message != "Failed to fetch calendar feed" {
			t.Fatalf("err = %v", err)
		}
	})

	t.Run("gives the connection five seconds", func(t *testing.T) {
		doer := &fakeDoer{do: func(request *http.Request) (*http.Response, error) {
			<-request.Context().Done()

			return nil, request.Context().Err()
		}}
		feed := newHTTPCalendarFeedGateway(doer)
		feed.connectTimeout = 20 * time.Millisecond

		_, err := feed.Fetch(feedURL)
		if code := refusalCode(t, err); code != "CALENDAR_FEED_FETCH" {
			t.Errorf("code = %q", code)
		}
	})

	t.Run("gives the body ten seconds", func(t *testing.T) {
		body := newBlockingBody()
		doer := &fakeDoer{do: func(*http.Request) (*http.Response, error) {
			return response(200, body, nil), nil
		}}
		feed := newHTTPCalendarFeedGateway(doer)
		feed.readTimeout = 20 * time.Millisecond

		_, err := feed.Fetch(feedURL)
		if code := refusalCode(t, err); code != "CALENDAR_FEED_FETCH" {
			t.Errorf("code = %q", code)
		}
	})

	t.Run("stops the clock once the body has arrived", func(t *testing.T) {
		body := &trackingBody{reader: strings.NewReader("BEGIN:VCALENDAR")}
		doer := &fakeDoer{do: func(*http.Request) (*http.Response, error) {
			return response(200, body, nil), nil
		}}
		feed := newHTTPCalendarFeedGateway(doer)
		feed.readTimeout = 20 * time.Millisecond

		got, err := feed.Fetch(feedURL)
		if err != nil || got != "BEGIN:VCALENDAR" {
			t.Fatalf("Fetch = (%q, %v)", got, err)
		}
		time.Sleep(50 * time.Millisecond)

		if body.closes.Load() != 1 {
			t.Errorf("body closes = %d, want 1", body.closes.Load())
		}
	})
}
