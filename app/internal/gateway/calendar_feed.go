// Package gateway implements the use cases' network-facing ports. It imports domain and contract
// only (#736); the SQLite driver and Wails stay outside it.
package gateway

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// Maximum calendar-feed response size in bytes, and the two request deadlines: connection plus
// headers, then the full body. These are the same numbers as the Electron gateway's
// JdkClientHttpRequestFactory connection and read deadlines.
const (
	MaxBodyBytes   = 1024 * 1024
	ConnectTimeout = 5 * time.Second
	ReadTimeout    = 10 * time.Second
)

// HTTPDoer is the subset of http.Client the gateway needs, injectable so no test opens a socket.
type HTTPDoer interface {
	Do(request *http.Request) (*http.Response, error)
}

// HTTPCalendarFeedGateway fetches an incident.io calendar feed over HTTPS.
type HTTPCalendarFeedGateway struct {
	client         HTTPDoer
	connectTimeout time.Duration
	readTimeout    time.Duration
}

// NewHTTPCalendarFeedGateway builds the production gateway. Redirects are refused outright rather
// than followed, which is also what keeps a redirect to a private address from being requested.
func NewHTTPCalendarFeedGateway() *HTTPCalendarFeedGateway {
	return newHTTPCalendarFeedGateway(&http.Client{
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	})
}

func newHTTPCalendarFeedGateway(client HTTPDoer) *HTTPCalendarFeedGateway {
	return &HTTPCalendarFeedGateway{
		client:         client,
		connectTimeout: ConnectTimeout,
		readTimeout:    ReadTimeout,
	}
}

// Fetch runs the URL rule, then GETs it and returns the UTF-8 body. The status mapping runs in its
// order: redirects, then authentication failures (401/403/404), then every other 4xx/5xx. The body
// is capped at 1 MB from Content-Length when declared and again as bytes arrive, so a chunked
// response cannot grow past the cap either.
func (g *HTTPCalendarFeedGateway) Fetch(rawURL string) (string, error) {
	if err := domain.ValidateCalendarFeedURL(rawURL); err != nil {
		return "", err
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", domain.NewCalendarFeedFetchError("Failed to fetch calendar feed", err)
	}

	response, err := g.requestHeaders(request, cancel)
	if err != nil {
		return "", err
	}
	if response == nil {
		return "", domain.NewCalendarFeedFetchError(
			"Failed to fetch calendar feed",
			errors.New("nil HTTP response"),
		)
	}
	if response.Body != nil {
		defer func() { _ = response.Body.Close() }()
	}

	if refusal := refuseStatus(response.StatusCode); refusal != nil {
		return "", refusal
	}
	if refusal := refuseOversizedContentLength(response); refusal != nil {
		return "", refusal
	}
	if response.Body == nil {
		return "", nil
	}

	return g.readResponseBody(response, cancel)
}

func (g *HTTPCalendarFeedGateway) requestHeaders(
	request *http.Request,
	cancel context.CancelFunc,
) (*http.Response, error) {
	type doResult struct {
		response *http.Response
		err      error
	}
	results := make(chan doResult, 1)
	go func() {
		response, err := g.client.Do(request)
		results <- doResult{response: response, err: err}
	}()

	timer := time.NewTimer(g.connectTimeout)
	defer timer.Stop()

	select {
	case result := <-results:
		if result.err != nil {
			return nil, domain.NewCalendarFeedFetchError("Failed to fetch calendar feed", result.err)
		}

		return result.response, nil
	case <-timer.C:
		cancel()
		go func() {
			result := <-results
			if result.response != nil && result.response.Body != nil {
				_ = result.response.Body.Close()
			}
		}()

		return nil, domain.NewCalendarFeedFetchError(
			"Failed to fetch calendar feed",
			context.DeadlineExceeded,
		)
	}
}

func (g *HTTPCalendarFeedGateway) readResponseBody(
	response *http.Response,
	cancel context.CancelFunc,
) (string, error) {
	type bodyResult struct {
		text string
		err  error
	}
	results := make(chan bodyResult, 1)
	go func() {
		text, err := readBody(response.Body)
		results <- bodyResult{text: text, err: err}
	}()

	timer := time.NewTimer(g.readTimeout)
	defer timer.Stop()

	select {
	case result := <-results:
		if result.err != nil {
			var appErr *domain.AppError
			if errors.As(result.err, &appErr) {
				return "", result.err
			}

			return "", domain.NewCalendarFeedFetchError("Failed to fetch calendar feed", result.err)
		}

		return result.text, nil
	case <-timer.C:
		cancel()
		_ = response.Body.Close()

		return "", domain.NewCalendarFeedFetchError(
			"Failed to fetch calendar feed",
			context.DeadlineExceeded,
		)
	}
}

func refuseStatus(status int) error {
	if status >= 300 && status < 400 {
		return domain.NewCalendarFeedFetchError("Calendar feed redirects are not allowed")
	}
	if status == 401 || status == 403 || status == 404 {
		return domain.NewCalendarFeedAuthenticationError()
	}
	if status >= 400 && status < 600 {
		return domain.NewCalendarFeedFetchError(
			"Calendar feed upstream returned HTTP " + strconv.Itoa(status),
		)
	}

	return nil
}

func refuseOversizedContentLength(response *http.Response) error {
	declared := response.Header.Get("Content-Length")
	if declared == "" {
		return nil
	}
	length, err := strconv.ParseFloat(strings.TrimSpace(declared), 64)
	if err == nil && length > MaxBodyBytes {
		return domain.NewCalendarFeedFetchError("Calendar feed response body exceeds maximum size")
	}

	return nil
}

func readBody(body io.Reader) (string, error) {
	buffer := make([]byte, 0, 32*1024)
	chunk := make([]byte, 32*1024)
	for {
		read, err := body.Read(chunk)
		if read > 0 {
			if len(buffer)+read > MaxBodyBytes {
				return "", domain.NewCalendarFeedFetchError(
					"Calendar feed response body exceeds maximum size",
				)
			}
			buffer = append(buffer, chunk[:read]...)
		}
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return "", err
		}
	}

	return strings.ToValidUTF8(string(buffer), "\uFFFD"), nil
}
