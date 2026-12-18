package store

import (
	"database/sql"
	"errors"
	"fmt"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"

	_ "modernc.org/sqlite"
)

// OPEN_PRAGMAS are the pragmas every connection gets, applied in the DSN and never anywhere else.
// foreign_keys is off by default in SQLite, and a cascade rule that is not enforced is a rule that
// silently leaves orphans behind when a period is deleted.
const openPragmas = "?_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)"

// OpenSQLiteDatabase opens (creating it if needed) the SQLite file the app keeps in its data
// directory.
func OpenSQLiteDatabase(file string) (Database, error) {
	db, err := sql.Open("sqlite", file+openPragmas)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)

	// database/sql opens lazily; ping so a bad path or DSN fails here, next to the open call.
	if err := db.Ping(); err != nil {
		_ = db.Close()
		return nil, err
	}

	return &sqliteDatabase{db: db}, nil
}

type sqliteDatabase struct {
	db      *sql.DB
	mu      sync.Mutex
	tx      *sql.Tx
	txOwner atomic.Uint64
}

type sqlExecutor interface {
	Exec(query string, args ...any) (sql.Result, error)
	Query(query string, args ...any) (*sql.Rows, error)
	Prepare(query string) (*sql.Stmt, error)
}

// withExecutor serializes operations on the one shared connection. A transaction owns the lock
// for its whole callback; calls made by that same goroutine join the open transaction through
// txOwner, while every other goroutine blocks until the transaction commits or rolls back instead
// of borrowing the transaction handle.
func (d *sqliteDatabase) withExecutor(work func(sqlExecutor) error) error {
	owner := currentGoroutineID()
	if owner != 0 && d.txOwner.Load() == owner {
		return work(d.tx)
	}

	d.mu.Lock()
	defer d.mu.Unlock()

	return work(d.db)
}

// currentGoroutineID identifies the goroutine that owns an open transaction so nested calls from
// the callback can join it without a reentrant API on Database. The runtime stack header is the
// only stable standard-library source for it.
func currentGoroutineID() uint64 {
	var buffer [64]byte
	n := runtime.Stack(buffer[:], false)
	const prefix = "goroutine "
	if n <= len(prefix) {
		return 0
	}
	fields := strings.Fields(string(buffer[len(prefix):n]))
	if len(fields) == 0 {
		return 0
	}
	id, err := strconv.ParseUint(fields[0], 10, 64)
	if err != nil {
		return 0
	}

	return id
}

func (d *sqliteDatabase) Exec(query string) error {
	return d.withExecutor(func(exec sqlExecutor) error {
		_, err := exec.Exec(query)
		return err
	})
}

func (d *sqliteDatabase) Prepare(query string) (Statement, error) {
	var prepared *sql.Stmt
	err := d.withExecutor(func(exec sqlExecutor) error {
		stmt, err := exec.Prepare(query)
		if err != nil {
			return err
		}
		prepared = stmt
		return nil
	})
	if err != nil {
		return nil, err
	}

	return &sqliteStatement{stmt: prepared}, nil
}

func (d *sqliteDatabase) Run(query string, parameters ...SqlParameter) (WriteResult, error) {
	var result sql.Result
	err := d.withExecutor(func(exec sqlExecutor) error {
		stmt, err := exec.Prepare(query)
		if err != nil {
			return err
		}
		defer func() { _ = stmt.Close() }()

		result, err = stmt.Exec(parameters...)
		return err
	})
	if err != nil {
		return WriteResult{}, err
	}

	return writeResult(result)
}

func (d *sqliteDatabase) Get(query string, parameters ...SqlParameter) (Row, bool, error) {
	var row Row
	var found bool
	err := d.withExecutor(func(exec sqlExecutor) error {
		stmt, err := exec.Prepare(query)
		if err != nil {
			return err
		}
		defer func() { _ = stmt.Close() }()

		rows, err := stmt.Query(parameters...)
		if err != nil {
			return err
		}
		defer func() { _ = rows.Close() }()

		columns, err := rows.Columns()
		if err != nil {
			return err
		}
		if !rows.Next() {
			return rows.Err()
		}

		row, err = scanRow(rows, columns)
		if err != nil {
			return err
		}
		found = true
		return nil
	})
	if err != nil {
		return Row{}, false, err
	}

	return row, found, nil
}

func (d *sqliteDatabase) All(query string, parameters ...SqlParameter) ([]Row, error) {
	result := make([]Row, 0)
	err := d.withExecutor(func(exec sqlExecutor) error {
		stmt, err := exec.Prepare(query)
		if err != nil {
			return err
		}
		defer func() { _ = stmt.Close() }()

		rows, err := stmt.Query(parameters...)
		if err != nil {
			return err
		}
		defer func() { _ = rows.Close() }()

		columns, err := rows.Columns()
		if err != nil {
			return err
		}

		for rows.Next() {
			row, err := scanRow(rows, columns)
			if err != nil {
				return err
			}
			result = append(result, row)
		}

		return rows.Err()
	})
	if err != nil {
		return nil, err
	}

	return result, nil
}

func (d *sqliteDatabase) Transaction(work func() error) error {
	owner := currentGoroutineID()
	if owner != 0 && d.txOwner.Load() == owner {
		return errors.New("transaction() cannot nest: the inner commit would end the outer transaction")
	}

	d.mu.Lock()
	defer d.mu.Unlock()

	tx, err := d.db.Begin()
	if err != nil {
		return err
	}

	d.tx = tx
	d.txOwner.Store(owner)
	committed := false
	defer func() {
		if !committed {
			_ = tx.Rollback()
		}
		d.tx = nil
		d.txOwner.Store(0)
	}()

	if err := work(); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	committed = true

	return nil
}

func (d *sqliteDatabase) Close() error {
	d.mu.Lock()
	defer d.mu.Unlock()

	return d.db.Close()
}

type sqliteStatement struct {
	stmt *sql.Stmt
}

func (s *sqliteStatement) Run(parameters ...SqlParameter) (WriteResult, error) {
	result, err := s.stmt.Exec(parameters...)
	if err != nil {
		return WriteResult{}, err
	}

	return writeResult(result)
}

func (s *sqliteStatement) Get(parameters ...SqlParameter) (Row, bool, error) {
	rows, err := s.stmt.Query(parameters...)
	if err != nil {
		return Row{}, false, err
	}
	defer func() { _ = rows.Close() }()

	columns, err := rows.Columns()
	if err != nil {
		return Row{}, false, err
	}
	if !rows.Next() {
		if err := rows.Err(); err != nil {
			return Row{}, false, err
		}

		return Row{}, false, nil
	}

	row, err := scanRow(rows, columns)
	if err != nil {
		return Row{}, false, err
	}

	return row, true, nil
}

func (s *sqliteStatement) All(parameters ...SqlParameter) ([]Row, error) {
	rows, err := s.stmt.Query(parameters...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	columns, err := rows.Columns()
	if err != nil {
		return nil, err
	}

	result := make([]Row, 0)
	for rows.Next() {
		row, err := scanRow(rows, columns)
		if err != nil {
			return nil, err
		}
		result = append(result, row)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return result, nil
}

func (s *sqliteStatement) Close() error {
	return s.stmt.Close()
}

func writeResult(result sql.Result) (WriteResult, error) {
	changes, err := result.RowsAffected()
	if err != nil {
		return WriteResult{}, err
	}
	lastInsertRowid, err := result.LastInsertId()
	if err != nil {
		return WriteResult{}, err
	}

	return WriteResult{Changes: int(changes), LastInsertRowid: int(lastInsertRowid)}, nil
}

func scanRow(rows *sql.Rows, columns []string) (Row, error) {
	values := make([]any, len(columns))
	destinations := make([]any, len(columns))
	for index := range values {
		destinations[index] = &values[index]
	}
	if err := rows.Scan(destinations...); err != nil {
		return Row{}, fmt.Errorf("scan row: %w", err)
	}

	return newRow(columns, values), nil
}
