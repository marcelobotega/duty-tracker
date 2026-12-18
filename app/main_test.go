package main

import (
	"testing"
	"time"

	"github.com/marcelorodrigo/duty-tracker/app/internal/desktop"
)

func TestRunSmokePrintsPassAndQuitsZero(t *testing.T) {
	results := make(chan desktop.SmokeOutcome, 1)
	results <- desktop.SmokeOutcome{
		OK:      true,
		Stage:   "complete",
		Message: "passed",
		Stages:  []string{"window-ready", "report-walk-step"},
	}

	var codes []int32
	quits := 0
	runSmoke(results, time.Second, func(code int32) {
		codes = append(codes, code)
	}, func() {
		quits++
	})

	if quits != 1 {
		t.Fatalf("quit called %d times, want 1", quits)
	}
	if len(codes) != 1 || codes[0] != 0 {
		t.Fatalf("exit codes = %v, want [0]", codes)
	}
}

func TestRunSmokeReportsFailureAndQuitsNonZero(t *testing.T) {
	results := make(chan desktop.SmokeOutcome, 1)
	results <- desktop.SmokeOutcome{
		OK:      false,
		Stage:   "earnings-total",
		Message: "grandTotal 0.00 does not equal 263.64",
		Stages:  []string{"window-ready", "earnings-total"},
	}

	var codes []int32
	quits := 0
	runSmoke(results, time.Second, func(code int32) {
		codes = append(codes, code)
	}, func() {
		quits++
	})

	if quits != 1 {
		t.Fatalf("quit called %d times, want 1", quits)
	}
	if len(codes) != 1 || codes[0] != 1 {
		t.Fatalf("exit codes = %v, want [1]", codes)
	}
}

func TestRunSmokeReportsATimeoutAndQuitsNonZero(t *testing.T) {
	results := make(chan desktop.SmokeOutcome)

	var codes []int32
	quits := 0
	runSmoke(results, time.Millisecond, func(code int32) {
		codes = append(codes, code)
	}, func() {
		quits++
	})

	if quits != 1 {
		t.Fatalf("quit called %d times, want 1", quits)
	}
	if len(codes) != 1 || codes[0] != 1 {
		t.Fatalf("exit codes = %v, want [1]", codes)
	}
}
