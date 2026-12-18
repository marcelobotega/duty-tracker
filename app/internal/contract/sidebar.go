package contract

// SidebarSetRequest is the window's report that the sidebar is open, closed or unset (null).
type SidebarSetRequest struct {
	Open *bool `json:"open"`
}
