package contract

// PageQuery is the query every paginated operation takes: zero-based page, page size and the
// free-text sort specification parsed by the pagination use-case helper.
type PageQuery struct {
	Page *int    `json:"page,omitempty"`
	Size *int    `json:"size,omitempty"`
	Sort *string `json:"sort,omitempty"`
}
