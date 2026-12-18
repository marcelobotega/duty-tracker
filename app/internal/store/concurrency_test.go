package store

import (
	"sync"
	"testing"
	"time"
)

// A transaction is a seam on a single connection shared by the whole app: while one operation is
// inside a transaction, another goroutine's read must wait instead of borrowing the uncommitted
// transaction (or failing after it ends). The packaged smoke drives several queries at once, so
// this is the concurrent shape the app actually runs (#769).
func TestConcurrentOperationsWaitForAnInTransactionCommit(t *testing.T) {
	temp := newTempStore(t)
	database := temp.open().Database

	inserted := make(chan struct{})
	release := make(chan struct{})
	transactionDone := make(chan error, 1)

	go func() {
		transactionDone <- database.Transaction(func() error {
			if _, err := database.Run(
				`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
				 VALUES ('2026-04-27T00:00', '2026-05-04T00:00', '2026-04-20T10:00')`,
			); err != nil {
				return err
			}
			close(inserted)
			<-release

			return nil
		})
	}()

	<-inserted

	readDone := make(chan error, 1)
	var readTotal int
	go func() {
		row, ok, err := database.Get("SELECT COUNT(*) AS total FROM on_call_period")
		if err != nil {
			readDone <- err
			return
		}
		if !ok {
			readDone <- errMissingCount
			return
		}
		total, ok := row.Int("total")
		if !ok {
			readDone <- errMissingCount
			return
		}
		readTotal = total
		readDone <- nil
	}()

	select {
	case err := <-readDone:
		close(release)
		if txErr := <-transactionDone; txErr != nil {
			t.Errorf("transaction after early read: %v", txErr)
		}
		t.Fatalf("read completed inside the open transaction: total=%d err=%v", readTotal, err)
	case <-time.After(30 * time.Millisecond):
	}

	close(release)
	if err := <-transactionDone; err != nil {
		t.Fatalf("transaction: %v", err)
	}
	if err := <-readDone; err != nil {
		t.Fatalf("concurrent read: %v", err)
	}
	if readTotal != 1 {
		t.Fatalf("concurrent read total = %d, want 1 after commit", readTotal)
	}
}

var errMissingCount = &missingCountError{}

type missingCountError struct{}

func (*missingCountError) Error() string { return "count query returned no row" }

func TestConcurrentReadAndResetDoNotRaceOnTheTransactionHandle(t *testing.T) {
	temp := newTempStore(t)
	database := temp.open().Database

	var wg sync.WaitGroup
	errs := make(chan error, 8)
	for index := 0; index < 4; index++ {
		wg.Add(2)
		go func() {
			defer wg.Done()
			if _, _, err := database.Get("SELECT value FROM app_setting WHERE key = ?", "theme_preference"); err != nil {
				errs <- err
			}
		}()
		go func() {
			defer wg.Done()
			if err := database.Transaction(func() error {
				_, _, err := database.Get("SELECT COUNT(*) AS total FROM compensation_rate")
				return err
			}); err != nil {
				errs <- err
			}
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Errorf("concurrent operation failed: %v", err)
	}
}
