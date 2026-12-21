package domain

import (
	"errors"
	"strings"
	"testing"
)

type feedRefusal struct {
	url     string
	message string
}

// The refusals, message for message: a golden fixture quotes the exact text, so a reworded one
// fails the suite.
var calendarFeedRefusals = []feedRefusal{
	{"   ", "Calendar feed URL is not configured"},
	{"app.incident.io/feed.ics", "Calendar feed URL must use HTTPS"},
	{"ftp://app.incident.io/feed.ics", "Calendar feed URL must use HTTPS"},
	{"http://app.incident.io/feed.ics", "Calendar feed URL must use HTTPS"},
	{"https://app.incident.io/feed .ics", "Calendar feed URL is not a valid URL"},
	{"https://app.incident.io/%zz", "Calendar feed URL is not a valid URL"},
	{"https:app.incident.io/feed.ics", "Calendar feed URL is not a valid URL"},
	{"https:/app.incident.io/feed.ics", "Calendar feed URL is not a valid URL"},
	{"https://", "Calendar feed URL is not a valid URL"},
	{"https://localhost/feed.ics", "Calendar feed URL host is not allowed"},
	{"https://127.0.0.1/feed.ics", "Calendar feed URL host is not allowed"},
	{"https://10.1.2.3/feed.ics", "Calendar feed URL host is not allowed"},
	{"https://192.168.0.5/feed.ics", "Calendar feed URL host is not allowed"},
	{"https://172.16.0.1/feed.ics", "Calendar feed URL host is not allowed"},
	{"https://172.31.255.255/feed.ics", "Calendar feed URL host is not allowed"},
	{"https://169.254.169.254/feed.ics", "Calendar feed URL host is not allowed"},
	{"https://[::1]/feed.ics", "Calendar feed URL host is not allowed"},
	{"https://[fd00::1]/feed.ics", "Calendar feed URL host is not allowed"},
	{"https://calendar.google.com/feed.ics", "Calendar feed URL host must be app.incident.io"},
	{
		"https://app.incident.io/" + strings.Repeat("a", 2048),
		"Calendar feed URL must not exceed 2048 characters",
	},
}

func feedError(t *testing.T, rawURL string) *AppError {
	t.Helper()

	err := ValidateCalendarFeedURL(rawURL)
	if err == nil {
		t.Fatalf("%s was accepted, but the validator refused it", rawURL)
	}
	var appErr *AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("%s: err = %T, want *AppError", rawURL, err)
	}

	return appErr
}

func TestCalendarFeedURLRule(t *testing.T) {
	for _, tc := range calendarFeedRefusals {
		t.Run(tc.message+": "+tc.url, func(t *testing.T) {
			assertCalendarFeedRefusal(t, tc)
		})
	}

	t.Run("accepts incident.io feed URLs with a mixed-case host and alternate HTTPS origin", assertAcceptedCalendarFeedURLs)
	t.Run("refuses a URL without the // authority form", assertMissingAuthorityRefused)
	t.Run("refuses a public 172.x host as the wrong host, not as a private address", assertPublic172HostRefused)
}

func assertCalendarFeedRefusal(t *testing.T, tc feedRefusal) {
	t.Helper()

	appErr := feedError(t, tc.url)
	if appErr.Code != "INVALID_CALENDAR_FEED_URL" {
		t.Errorf("Code = %q", appErr.Code)
	}
	if appErr.Message != tc.message {
		t.Errorf("Message = %q, want %q", appErr.Message, tc.message)
	}
	if len(appErr.Details) != 1 || appErr.Details[0].Field != "calendarFeedUrl" ||
		appErr.Details[0].Message != tc.message {
		t.Errorf("Details = %+v", appErr.Details)
	}
}

func assertAcceptedCalendarFeedURLs(t *testing.T) {
	t.Helper()

	for _, rawURL := range []string{
		"https://app.incident.io/feed/abc.ics",
		"https://APP.Incident.io:8443/feed/abc.ics",
	} {
		if err := ValidateCalendarFeedURL(rawURL); err != nil {
			t.Errorf("ValidateCalendarFeedURL(%q) = %v, want accepted", rawURL, err)
		}
	}
}

func assertMissingAuthorityRefused(t *testing.T) {
	t.Helper()

	if got := feedError(t, "https:app.incident.io/feed.ics").Message; got != "Calendar feed URL is not a valid URL" {
		t.Errorf("message = %q", got)
	}
}

func assertPublic172HostRefused(t *testing.T) {
	t.Helper()

	if got := feedError(t, "https://172.32.0.1/feed.ics").Message; got != "Calendar feed URL host must be app.incident.io" {
		t.Errorf("message = %q", got)
	}
}
