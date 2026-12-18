package contract

// ExternalOpenRequest is the payload of external:open: the URL a user asked the app to hand to
// the default browser or mail client. The Go service applies the same https/http/mailto allowlist
// as the renderer-independent hardening rules.
type ExternalOpenRequest struct {
	URL string `json:"url"`
}
