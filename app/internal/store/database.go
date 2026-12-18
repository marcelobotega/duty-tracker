package store

// SqlParameter is what SQLite can bind to a placeholder. There is no boolean: SQLite has no
// boolean type, so a yes/no column is a TEXT or an INTEGER and the decision is made where the
// column is declared.
type SqlParameter = any

// WriteResult is what a write reports back. Both fields are ints, normalised from the driver's
// int64s so no repository has to decide what to do with a huge primary key.
type WriteResult struct {
	Changes         int
	LastInsertRowid int
}

// Statement is one prepared statement on the Database seam.
type Statement interface {
	Run(parameters ...SqlParameter) (WriteResult, error)
	Get(parameters ...SqlParameter) (Row, bool, error)
	All(parameters ...SqlParameter) ([]Row, error)
	Close() error
}

// Database is the seam between the store and whichever SQLite driver sits underneath. Everything
// above this file speaks these verbs; modernc.org/sqlite appears in exactly one module
// (sqlite.go), which is why the driver can be swapped without touching a repository or a migration.
type Database interface {
	// Exec runs a script holding several statements, with no parameters and no results. This is
	// how a migration file is applied; everything else goes through Prepare, Run, Get or All.
	Exec(sql string) error

	Prepare(sql string) (Statement, error)

	Run(sql string, parameters ...SqlParameter) (WriteResult, error)
	Get(sql string, parameters ...SqlParameter) (Row, bool, error)
	All(sql string, parameters ...SqlParameter) ([]Row, error)

	// Transaction runs work inside BEGIN/COMMIT, rolling back when it returns an error or panics.
	// It does not nest: a second call inside a transaction would either commit the outer one or
	// fail halfway, so it returns an error.
	Transaction(work func() error) error

	Close() error
}
