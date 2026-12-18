package contract

// SetupStatus is what the window knows about the first run. CompletedAt is the wall-clock minute
// the wizard was dealt with, or null when it never ran; Completed is true when either that record
// exists or the store holds more than the migrations' seed.
type SetupStatus struct {
	CompletedAt *string `json:"completedAt"`
	Completed   bool    `json:"completed"`
}
