package domain

import (
	"net/url"
	"regexp"
	"strings"
	"unicode"
)

// MaxCalendarFeedURLLength is the longest calendar feed URL the app accepts.
const MaxCalendarFeedURLLength = 2048

// AllowedCalendarFeedHost is the only host accepted for a calendar feed.
const AllowedCalendarFeedHost = "app.incident.io"

const calendarFeedURLField = "calendarFeedUrl"

const calendarFeedInvalidURLMessage = "Calendar feed URL is not a valid URL"

var (
	calendarFeedSchemePattern    = regexp.MustCompile(`^([A-Za-z][A-Za-z0-9+.-]*):`)
	calendarFeedAuthorityPattern = regexp.MustCompile(`(?i)^https://`)
	privateIPv4Pattern           = regexp.MustCompile(`^(127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)`)
	privateIPv6Pattern           = regexp.MustCompile(`^(fc|fd)[0-9a-f]{2}:`)
)

// ValidateCalendarFeedURL validates calendar feed URLs: only HTTPS URLs on the incident.io feed
// host are accepted, and private or local addresses are refused. Each refusal carries the field
// name for the profile form.
//
// Whitespace is rejected before parsing, and the authority form (`https://`) is required
// explicitly.
func ValidateCalendarFeedURL(rawURL string) error {
	if strings.TrimSpace(rawURL) == "" {
		return refuseCalendarFeedURL("Calendar feed URL is not configured")
	}

	if len(rawURL) > MaxCalendarFeedURLLength {
		return refuseCalendarFeedURL("Calendar feed URL must not exceed 2048 characters")
	}

	if containsWhitespace(rawURL) {
		return refuseCalendarFeedURL(calendarFeedInvalidURLMessage)
	}

	schemeMatch := calendarFeedSchemePattern.FindStringSubmatch(rawURL)
	if schemeMatch == nil || strings.ToLower(schemeMatch[1]) != "https" {
		return refuseCalendarFeedURL("Calendar feed URL must use HTTPS")
	}

	// Require an explicit authority; otherwise URL parsing may treat the address as opaque.
	if !calendarFeedAuthorityPattern.MatchString(rawURL) {
		return refuseCalendarFeedURL(calendarFeedInvalidURLMessage)
	}

	parsed, err := url.Parse(rawURL)
	if err != nil {
		return refuseCalendarFeedURL(calendarFeedInvalidURLMessage)
	}

	host := stripHostBrackets(parsed.Hostname())
	if host == "" {
		return refuseCalendarFeedURL(calendarFeedInvalidURLMessage)
	}

	if isPrivateOrLocalhost(host) {
		return refuseCalendarFeedURL("Calendar feed URL host is not allowed")
	}

	if strings.ToLower(host) != AllowedCalendarFeedHost {
		return refuseCalendarFeedURL("Calendar feed URL host must be " + AllowedCalendarFeedHost)
	}

	return nil
}

func containsWhitespace(text string) bool {
	for _, r := range text {
		if unicode.IsSpace(r) {
			return true
		}
	}

	return false
}

func stripHostBrackets(host string) string {
	if strings.HasPrefix(host, "[") && strings.HasSuffix(host, "]") {
		return host[1 : len(host)-1]
	}

	return host
}

func isPrivateOrLocalhost(host string) bool {
	lower := strings.ToLower(host)
	if lower == "localhost" {
		return true
	}
	if privateIPv4Pattern.MatchString(lower) {
		return true
	}
	if lower == "::1" || lower == "0:0:0:0:0:0:0:1" {
		return true
	}

	return privateIPv6Pattern.MatchString(lower) || strings.HasPrefix(lower, "fe80:")
}

func refuseCalendarFeedURL(message string) error {
	return NewInvalidCalendarFeedURL(message, calendarFeedURLField)
}
