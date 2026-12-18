package contract

// UpdateStatus is what Settings → Data prints: this build's version, the staged version if any,
// whether its notice was dismissed this launch, and whether automatic updates are on.
type UpdateStatus struct {
	Version   string  `json:"version"`
	Staged    *string `json:"staged"`
	Dismissed bool    `json:"dismissed"`
	Enabled   bool    `json:"enabled"`
}
