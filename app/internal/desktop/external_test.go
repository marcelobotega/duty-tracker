package desktop

import (
	"errors"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

func TestExternalOpenRefusesUnlistedSchemes(t *testing.T) {
	cases := []struct {
		name string
		url  string
	}{
		{name: "javascript scheme", url: "javascript:alert(1)"},
		{name: "file scheme", url: "file:///etc/passwd"},
		{name: "app scheme", url: "app://bundle/index.html"},
		{name: "wails scheme", url: "wails://localhost/index.html"},
		{name: "empty url", url: ""},
		{name: "not a url", url: "nonsense"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			called := false
			service := NewExternalService(func(string) error {
				called = true
				return nil
			})

			err := service.Open(contract.ExternalOpenRequest{URL: tc.url})
			if called {
				t.Fatalf("external opener was called for %q", tc.url)
			}

			var appErr *domain.AppError
			if !errors.As(err, &appErr) {
				t.Fatalf("err = %v (%T), want *domain.AppError", err, err)
			}
			if appErr.Code != "VALIDATION_FAILED" || appErr.Message != domain.ValidationFailedMessage {
				t.Fatalf("error = %+v, want VALIDATION_FAILED", appErr)
			}
			wantDetails := []domain.FieldIssue{{Field: "url", Message: ExternalURLRefusalMessage}}
			if !reflect.DeepEqual(appErr.Details, wantDetails) {
				t.Fatalf("details = %+v, want %+v", appErr.Details, wantDetails)
			}
		})
	}
}

func TestExternalOpenAcceptsAllowlistedSchemes(t *testing.T) {
	cases := []struct {
		name string
		url  string
		want string
	}{
		{name: "https", url: "https://example.com/docs?x=1", want: "https://example.com/docs?x=1"},
		{name: "http", url: "http://example.com/", want: "http://example.com/"},
		{name: "mailto", url: "mailto:someone@example.com", want: "mailto:someone@example.com"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var opened []string
			service := NewExternalService(func(url string) error {
				opened = append(opened, url)
				return nil
			})

			if err := service.Open(contract.ExternalOpenRequest{URL: tc.url}); err != nil {
				t.Fatalf("Open(%q): %v", tc.url, err)
			}
			if !reflect.DeepEqual(opened, []string{tc.want}) {
				t.Fatalf("opened = %v, want [%s]", opened, tc.want)
			}
		})
	}
}

func TestOpenExternalURLHelperGatesEveryOpen(t *testing.T) {
	var opened []string
	if err := OpenExternalURL("https://github.com/marcelorodrigo/duty-tracker", func(url string) error {
		opened = append(opened, url)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(opened, []string{"https://github.com/marcelorodrigo/duty-tracker"}) {
		t.Fatalf("opened = %v", opened)
	}

	if err := OpenExternalURL("javascript:alert(1)", func(string) error {
		t.Fatal("opener called for unlisted scheme")
		return nil
	}); err == nil {
		t.Fatal("OpenExternalURL accepted javascript:")
	}
}
