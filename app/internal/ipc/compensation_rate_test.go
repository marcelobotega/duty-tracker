package ipc

import (
	"fmt"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

func rateStringPtr(value string) *string { return &value }

// fakeRates is an in-memory compensation_rate table for the IPC tests. The real store is
// exercised by the golden replay and the store suite.
type fakeRates struct {
	rows []usecase.RateRow
}

func newFakeRates() *fakeRates {
	repo := &fakeRates{}
	repo.rows = append(repo.rows,
		usecase.RateRow{ID: 1, RateCategory: "ONCALL_WEEKDAY_SATURDAY", Label: "On-call Monday–Saturday", Percentage: "0.0000"},
		usecase.RateRow{ID: 2, RateCategory: "ONCALL_SUNDAY_HOLIDAY", Label: "On-call Sunday / Holiday", Percentage: "0.0000"},
		usecase.RateRow{ID: 3, RateCategory: "OVERTIME_BASE", Label: "Overtime base rate", Percentage: "100.0000"},
	)
	id := 4
	for _, dayType := range []string{"WEEKDAY", "SATURDAY", "SUNDAY_HOLIDAY"} {
		for hour := 0; hour < 24; hour++ {
			repo.rows = append(repo.rows, fakeAllowanceRow(id, dayType, hour))
			id++
		}
	}
	return repo
}

func fakeAllowanceRow(id int, dayType string, hour int) usecase.RateRow {
	timeFrom := fmt.Sprintf("%02d:00:00", hour)
	timeTo := fmt.Sprintf("%02d:00:00", (hour+1)%24)
	return usecase.RateRow{
		ID:              id,
		RateCategory:    "OVERTIME_ALLOWANCE",
		OvertimeDayType: rateStringPtr(dayType),
		Label:           fmt.Sprintf("%s %02d:00-%02d:00", dayType, hour, (hour+1)%24),
		TimeFrom:        &timeFrom,
		TimeTo:          &timeTo,
		Percentage:      fakeAllowancePercentage(dayType, hour),
	}
}

func fakeAllowancePercentage(dayType string, hour int) string {
	switch dayType {
	case "WEEKDAY":
		switch {
		case hour < 6 || hour >= 22:
			return "50.0000"
		case hour >= 18:
			return "35.0000"
		}
	case "SATURDAY":
		if hour < 22 {
			return "50.0000"
		}
		return "75.0000"
	case "SUNDAY_HOLIDAY":
		return "100.0000"
	}

	return "0.0000"
}

func (r *fakeRates) FindAll() ([]usecase.RateRow, error) {
	return append([]usecase.RateRow(nil), r.rows...), nil
}

func (r *fakeRates) FindById(id int) (*usecase.RateRow, error) {
	for i := range r.rows {
		if r.rows[i].ID == id {
			row := r.rows[i]
			return &row, nil
		}
	}
	return nil, nil
}

func (r *fakeRates) FindByCategory(category string) ([]usecase.RateRow, error) {
	var rows []usecase.RateRow
	for _, row := range r.rows {
		if row.RateCategory == category {
			rows = append(rows, row)
		}
	}
	return rows, nil
}

func (r *fakeRates) FindByCategoryAndOvertimeDayType(category, overtimeDayType string) ([]usecase.RateRow, error) {
	var rows []usecase.RateRow
	for _, row := range r.rows {
		if row.RateCategory == category && row.OvertimeDayType != nil && *row.OvertimeDayType == overtimeDayType {
			rows = append(rows, row)
		}
	}
	return rows, nil
}

func compareSortField(row usecase.RateRow, field string) (string, bool) {
	switch field {
	case "id":
		return fmt.Sprintf("%09d", row.ID), true
	case "rateCategory":
		return row.RateCategory, true
	case "overtimeDayType":
		if row.OvertimeDayType == nil {
			return "", false
		}
		return *row.OvertimeDayType, true
	case "label":
		return row.Label, true
	case "timeFrom":
		if row.TimeFrom == nil {
			return "", false
		}
		return *row.TimeFrom, true
	case "timeTo":
		if row.TimeTo == nil {
			return "", false
		}
		return *row.TimeTo, true
	case "percentage":
		// All seed values are a fixed width at scale 4; numeric order agrees with lexicographic
		// order only after padding, so parse the integer part through a small comparison below.
		return row.Percentage, true
	default:
		return "", false
	}
}

func percentageValue(text string) int {
	value, _ := strconv.Atoi(strings.ReplaceAll(text, ".", ""))
	return value
}

func lessRate(left, right usecase.RateRow, sorts []usecase.SortOrder) bool {
	for _, order := range sorts {
		if order.Field == "percentage" {
			if result, decided := compareRatePercentage(left, right, order.Direction); decided {
				return result
			}
			continue
		}
		if result, decided := compareOrderField(left, right, order); decided {
			return result
		}
	}
	return false
}

func compareRatePercentage(left, right usecase.RateRow, direction usecase.SortDirection) (bool, bool) {
	leftValue, rightValue := percentageValue(left.Percentage), percentageValue(right.Percentage)
	if leftValue == rightValue {
		return false, false
	}
	if direction == usecase.SortAscending {
		return leftValue < rightValue, true
	}
	return leftValue > rightValue, true
}

func compareOrderField(left, right usecase.RateRow, order usecase.SortOrder) (bool, bool) {
	leftValue, leftOK := compareSortField(left, order.Field)
	rightValue, rightOK := compareSortField(right, order.Field)
	if leftOK != rightOK {
		if order.Direction == usecase.SortAscending {
			return leftOK, true
		}
		return !leftOK, true
	}
	if !leftOK || leftValue == rightValue {
		return false, false
	}
	if order.Direction == usecase.SortAscending {
		return leftValue < rightValue, true
	}
	return leftValue > rightValue, true
}

func (r *fakeRates) FindPage(limit, offset int, sorts []usecase.SortOrder) ([]usecase.RateRow, error) {
	rows := append([]usecase.RateRow(nil), r.rows...)
	sort.SliceStable(rows, func(i, j int) bool { return lessRate(rows[i], rows[j], sorts) })
	if offset >= len(rows) {
		return []usecase.RateRow{}, nil
	}
	end := offset + limit
	if end > len(rows) {
		end = len(rows)
	}
	return rows[offset:end], nil
}

func (r *fakeRates) Count() (int, error) { return len(r.rows), nil }

func (r *fakeRates) Create(values usecase.RateColumns) (*usecase.RateRow, error) {
	maxID := 0
	for _, row := range r.rows {
		if row.ID > maxID {
			maxID = row.ID
		}
	}
	row := usecase.RateRow{
		ID:              maxID + 1,
		RateCategory:    values.RateCategory,
		OvertimeDayType: values.OvertimeDayType,
		Label:           values.Label,
		TimeFrom:        values.TimeFrom,
		TimeTo:          values.TimeTo,
		Percentage:      values.Percentage,
	}
	r.rows = append(r.rows, row)
	return &row, nil
}

func (r *fakeRates) Update(id int, label, percentage string) (bool, error) {
	for i := range r.rows {
		if r.rows[i].ID == id {
			r.rows[i].Label = label
			r.rows[i].Percentage = percentage
			return true, nil
		}
	}
	return false, nil
}

func (r *fakeRates) DeleteById(id int) (bool, error) {
	for i := range r.rows {
		if r.rows[i].ID == id {
			r.rows = append(r.rows[:i], r.rows[i+1:]...)
			return true, nil
		}
	}
	return false, nil
}

func newRateServiceFixture() (*CompensationRateService, *fakeRates) {
	repo := newFakeRates()
	return NewCompensationRateService(repo), repo
}

func TestCompensationRateIPC(t *testing.T) {
	t.Run("list answers the default page in id order", rateListDefaultPage)
	t.Run("list pages from the offset and keeps the whole table in the totals", rateListOffsetPage)
	t.Run("list sorts on the whitelist with the id order the query names", rateListSorting)
	t.Run("list refuses a sort field outside the whitelist with the app message", rateListUnknownSort)
	t.Run("list refuses a page size the binding would have refused", rateListInvalidSize)
	t.Run("create writes an OVERTIME_ALLOWANCE slot and answers it as stored", rateCreateStored)
	t.Run("create rounds the percentage at NUMERIC(10,4)", rateCreateRounds)
	t.Run("create and update refuse a percentage the column could not hold", rateRefuseOversizedPercentage)
	t.Run("create refuses a slot that repeats one already in the table, comparing times not text", rateCreateDuplicate)
	t.Run("create refuses a payload without a day type, with the field that is missing", rateCreateMissingDayType)
	t.Run("create refuses a payload without both slot boundaries", rateCreateMissingBoundaries)
	t.Run("create refuses a boundary the boundary itself cannot read, before the use case runs", rateCreateUnreadableBoundary)
	t.Run("update writes the label and percentage and leaves the slot alone", rateUpdateWrites)
	t.Run("update refuses a rate that does not exist", rateUpdateMissing)
	t.Run("update refuses a negative percentage at the boundary, keeping the column unsigned", rateUpdateNegativePercentage)
	t.Run("update refuses an update without a label, because the column is NOT NULL", rateUpdateMissingLabel)
	t.Run("delete deletes an allowance slot and answers with no data", rateDeleteSlot)
	t.Run("delete refuses the base rates, naming the id", rateDeleteProtected)
	t.Run("delete refuses a rate that is not there, and a second delete of the one that was", rateDeleteMissingTwice)
}

func rateListDefaultPage(t *testing.T) {
	service, _ := newRateServiceFixture()

	page, err := service.List(contract.PageQuery{})
	if err != nil {
		t.Fatal(err)
	}
	if page.Page != 0 || page.Size != 20 || page.TotalElements != 75 || page.TotalPages != 4 ||
		len(page.Content) != 20 {
		t.Fatalf("page metadata = %+v", page)
	}
	assertDefaultPageFirstRow(t, page.Content[0])
	assertDefaultPageFourthRow(t, page.Content[3])
}

func assertDefaultPageFirstRow(t *testing.T, first contract.CompensationRateResponse) {
	t.Helper()

	if first.ID != 1 || first.RateCategory != "ONCALL_WEEKDAY_SATURDAY" ||
		first.OvertimeDayType != nil || first.Label != "On-call Monday–Saturday" ||
		first.TimeFrom != nil || first.TimeTo != nil || first.Percentage != "0.0000" {
		t.Errorf("first = %+v", first)
	}
}

func assertDefaultPageFourthRow(t *testing.T, fourth contract.CompensationRateResponse) {
	t.Helper()

	if fourth.ID != 4 || fourth.TimeFrom == nil || *fourth.TimeFrom != "00:00" ||
		fourth.TimeTo == nil || *fourth.TimeTo != "01:00" || fourth.Percentage != "50.0000" {
		t.Errorf("fourth = %+v", fourth)
	}
}

func rateListOffsetPage(t *testing.T) {
	service, _ := newRateServiceFixture()

	pageNumber := 3
	size := 20
	page, err := service.List(contract.PageQuery{Page: &pageNumber, Size: &size})
	if err != nil {
		t.Fatal(err)
	}
	gotIDs := []int{}
	for _, rate := range page.Content {
		gotIDs = append(gotIDs, rate.ID)
	}
	wantIDs := []int{61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75}
	if !reflect.DeepEqual(gotIDs, wantIDs) || page.TotalElements != 75 || page.TotalPages != 4 {
		t.Errorf("ids = %v, metadata = %+v", gotIDs, page)
	}
}

func rateListSorting(t *testing.T) {
	service, _ := newRateServiceFixture()

	size := 5
	byPercentage, err := service.List(contract.PageQuery{
		Size: &size, Sort: rateStringPtr("percentage,desc;id,asc"),
	})
	if err != nil {
		t.Fatal(err)
	}
	byTimeFrom, err := service.List(contract.PageQuery{
		Size: &size, Sort: rateStringPtr("timeFrom,asc;id,asc"),
	})
	if err != nil {
		t.Fatal(err)
	}

	percentageIDs := []int{}
	for _, rate := range byPercentage.Content {
		percentageIDs = append(percentageIDs, rate.ID)
	}
	timeIDs := []int{}
	for _, rate := range byTimeFrom.Content {
		timeIDs = append(timeIDs, rate.ID)
	}
	if !reflect.DeepEqual(percentageIDs, []int{3, 52, 53, 54, 55}) {
		t.Errorf("percentage ids = %v", percentageIDs)
	}
	if !reflect.DeepEqual(timeIDs, []int{4, 28, 52, 5, 29}) {
		t.Errorf("timeFrom ids = %v", timeIDs)
	}
}

func rateListUnknownSort(t *testing.T) {
	service, _ := newRateServiceFixture()

	_, err := service.List(contract.PageQuery{Sort: rateStringPtr("secretField")})
	refusal := appError(t, err)
	if refusal.Code != "INVALID_PAGINATION" ||
		refusal.Message != "Unknown sort field 'secretField'. Allowed fields: [id, label, overtimeDayType, percentage, rateCategory, timeFrom, timeTo]." {
		t.Errorf("refusal = %+v", refusal)
	}
}

func rateListInvalidSize(t *testing.T) {
	service, _ := newRateServiceFixture()

	size := 101
	_, err := service.List(contract.PageQuery{Size: &size})
	refusal := appError(t, err)
	if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 1 ||
		refusal.Details[0].Field != "size" {
		t.Errorf("refusal = %+v", refusal)
	}
}

func rateCreateStored(t *testing.T) {
	service, repo := newRateServiceFixture()
	label := "Weekday 22:30-22:45"
	dayType := "WEEKDAY"
	from := "22:30"
	to := "22:45"
	percentage := "62.5"

	got, err := service.Create(contract.CompensationRateInput{
		OvertimeDayType: &dayType,
		Label:           &label,
		TimeFrom:        &from,
		TimeTo:          &to,
		Percentage:      &percentage,
	})
	if err != nil {
		t.Fatal(err)
	}
	assertCreatedRateResponse(t, got, label)

	stored, err := repo.FindById(76)
	if err != nil || stored == nil {
		t.Fatalf("stored = (%+v, %v)", stored, err)
	}
	if stored.TimeFrom == nil || *stored.TimeFrom != "22:30:00" ||
		stored.TimeTo == nil || *stored.TimeTo != "22:45:00" ||
		stored.Percentage != "62.5000" {
		t.Errorf("stored row = %+v", stored)
	}
}

func assertCreatedRateResponse(t *testing.T, got contract.CompensationRateResponse, label string) {
	t.Helper()

	if got.ID != 76 || got.RateCategory != "OVERTIME_ALLOWANCE" ||
		got.Label != label || got.TimeFrom == nil || *got.TimeFrom != "22:30" ||
		got.TimeTo == nil || *got.TimeTo != "22:45" || got.Percentage != "62.5000" {
		t.Errorf("response = %+v", got)
	}
}

func rateCreateRounds(t *testing.T) {
	service, _ := newRateServiceFixture()
	label := "Weekday 22:30-22:45"
	dayType := "WEEKDAY"
	from := "22:30"
	to := "22:45"
	percentage := "62.34567"

	got, err := service.Create(contract.CompensationRateInput{
		OvertimeDayType: &dayType, Label: &label, TimeFrom: &from, TimeTo: &to, Percentage: &percentage,
	})
	if err != nil {
		t.Fatal(err)
	}
	if got.Percentage != "62.3457" {
		t.Errorf("percentage = %q, want 62.3457", got.Percentage)
	}
}

func rateRefuseOversizedPercentage(t *testing.T) {
	service, _ := newRateServiceFixture()
	label := "x"
	dayType := "WEEKDAY"
	from := "22:30"
	to := "22:45"
	tooWide := "999999.99995"

	_, err := service.Create(contract.CompensationRateInput{
		OvertimeDayType: &dayType, Label: &label, TimeFrom: &from, TimeTo: &to, Percentage: &tooWide,
	})
	refusal := appError(t, err)
	if refusal.Code != "INVALID_COMPENSATION_RATE" ||
		refusal.Message != "percentage must be less than 1000000" ||
		len(refusal.Details) != 1 || refusal.Details[0].Field != "percentage" {
		t.Errorf("create refusal = %+v", refusal)
	}

	million := "1000000.0000"
	_, err = service.Update(contract.CompensationRateEdit{ID: 4, Label: &label, Percentage: &million})
	refusal = appError(t, err)
	if refusal.Code != "INVALID_COMPENSATION_RATE" ||
		refusal.Message != "percentage must be less than 1000000" ||
		len(refusal.Details) != 1 || refusal.Details[0].Field != "percentage" {
		t.Errorf("update refusal = %+v", refusal)
	}
}

func rateCreateDuplicate(t *testing.T) {
	service, repo := newRateServiceFixture()
	label := "Another 18:00 slot"
	dayType := "WEEKDAY"
	from := "18:00"
	to := "19:00"
	percentage := "40.0"

	_, err := service.Create(contract.CompensationRateInput{
		OvertimeDayType: &dayType, Label: &label, TimeFrom: &from, TimeTo: &to, Percentage: &percentage,
	})
	refusal := appError(t, err)
	if refusal.Code != "DUPLICATE_COMPENSATION_RATE" ||
		refusal.Message != "An OVERTIME_ALLOWANCE rate already exists for overtimeDayType=WEEKDAY timeFrom=18:00 timeTo=19:00" {
		t.Errorf("refusal = %+v", refusal)
	}
	count, _ := repo.Count()
	if count != 75 {
		t.Errorf("count = %d, want 75", count)
	}
}

func rateCreateMissingDayType(t *testing.T) {
	service, _ := newRateServiceFixture()
	label := "No day type"
	from := "10:00"
	to := "10:30"
	percentage := "50.0"

	_, err := service.Create(contract.CompensationRateInput{
		Label: &label, TimeFrom: &from, TimeTo: &to, Percentage: &percentage,
	})
	refusal := appError(t, err)
	if refusal.Code != "INVALID_COMPENSATION_RATE" ||
		refusal.Message != "overtimeDayType is required" ||
		len(refusal.Details) != 1 || refusal.Details[0].Field != "overtimeDayType" ||
		refusal.Details[0].Message != "overtimeDayType is required" {
		t.Errorf("refusal = %+v", refusal)
	}
}

func rateCreateMissingBoundaries(t *testing.T) {
	service, _ := newRateServiceFixture()
	label := "No slot"
	dayType := "WEEKDAY"
	to := "22:45"
	percentage := "50.0"

	_, err := service.Create(contract.CompensationRateInput{
		OvertimeDayType: &dayType, Label: &label, TimeTo: &to, Percentage: &percentage,
	})
	refusal := appError(t, err)
	if refusal.Message != "timeFrom and timeTo are required" ||
		len(refusal.Details) != 1 || refusal.Details[0].Field != "timeFrom" {
		t.Errorf("refusal = %+v", refusal)
	}
}

func rateCreateUnreadableBoundary(t *testing.T) {
	service, _ := newRateServiceFixture()
	label := "Bad slot"
	dayType := "WEEKDAY"
	from := "8:00"
	to := "09:00"
	percentage := "50.0"

	_, err := service.Create(contract.CompensationRateInput{
		OvertimeDayType: &dayType, Label: &label, TimeFrom: &from, TimeTo: &to, Percentage: &percentage,
	})
	refusal := appError(t, err)
	if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 1 ||
		refusal.Details[0].Field != "timeFrom" {
		t.Errorf("refusal = %+v", refusal)
	}
}

func rateUpdateWrites(t *testing.T) {
	service, repo := newRateServiceFixture()
	label := "Weekday 00:00-01:00 (edited)"
	percentage := "62.5"

	got, err := service.Update(contract.CompensationRateEdit{
		ID: 4, Label: &label, Percentage: &percentage,
	})
	if err != nil {
		t.Fatal(err)
	}
	if got.ID != 4 || got.RateCategory != "OVERTIME_ALLOWANCE" ||
		got.Label != label || got.TimeFrom == nil || *got.TimeFrom != "00:00" ||
		got.TimeTo == nil || *got.TimeTo != "01:00" || got.Percentage != "62.5000" {
		t.Errorf("response = %+v", got)
	}
	stored, _ := repo.FindById(4)
	if stored == nil || stored.TimeFrom == nil || *stored.TimeFrom != "00:00:00" ||
		stored.RateCategory != "OVERTIME_ALLOWANCE" {
		t.Errorf("stored = %+v", stored)
	}
}

func rateUpdateMissing(t *testing.T) {
	service, _ := newRateServiceFixture()
	label := "Nobody's rate"
	percentage := "50.0"

	_, err := service.Update(contract.CompensationRateEdit{
		ID: 9999, Label: &label, Percentage: &percentage,
	})
	refusal := appError(t, err)
	if refusal.Code != "COMPENSATION_RATE_MISSING" || refusal.Message != "Rate not found: 9999" {
		t.Errorf("refusal = %+v", refusal)
	}
}

func rateUpdateNegativePercentage(t *testing.T) {
	service, _ := newRateServiceFixture()
	label := "x"
	percentage := "-1.0000"

	_, err := service.Update(contract.CompensationRateEdit{
		ID: 4, Label: &label, Percentage: &percentage,
	})
	refusal := appError(t, err)
	if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 1 ||
		refusal.Details[0].Field != "percentage" {
		t.Errorf("refusal = %+v", refusal)
	}
}

func rateUpdateMissingLabel(t *testing.T) {
	service, _ := newRateServiceFixture()
	percentage := "50.0000"

	_, err := service.Update(contract.CompensationRateEdit{ID: 4, Percentage: &percentage})
	refusal := appError(t, err)
	if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 1 ||
		refusal.Details[0].Field != "label" {
		t.Errorf("refusal = %+v", refusal)
	}
}

func rateDeleteSlot(t *testing.T) {
	service, repo := newRateServiceFixture()

	if err := service.Delete(contract.CompensationRateDeleteRequest{ID: 4}); err != nil {
		t.Fatal(err)
	}
	missing, _ := repo.FindById(4)
	if missing != nil {
		t.Fatalf("find after delete = %+v, want nil", missing)
	}
	count, _ := repo.Count()
	if count != 74 {
		t.Errorf("count = %d, want 74", count)
	}
}

func rateDeleteProtected(t *testing.T) {
	service, repo := newRateServiceFixture()

	err := service.Delete(contract.CompensationRateDeleteRequest{ID: 1})
	refusal := appError(t, err)
	if refusal.Code != "PROTECTED_COMPENSATION_RATE" ||
		refusal.Message != "Compensation rate 1 is protected and cannot be deleted; only OVERTIME_ALLOWANCE rates may be deleted" {
		t.Errorf("refusal = %+v", refusal)
	}
	kept, _ := repo.FindById(1)
	if kept == nil {
		t.Error("protected rate was deleted")
	}
}

func rateDeleteMissingTwice(t *testing.T) {
	service, _ := newRateServiceFixture()

	err := service.Delete(contract.CompensationRateDeleteRequest{ID: 9999})
	refusal := appError(t, err)
	if refusal.Code != "COMPENSATION_RATE_MISSING" || refusal.Message != "Rate not found: 9999" {
		t.Errorf("missing refusal = %+v", refusal)
	}

	if err := service.Delete(contract.CompensationRateDeleteRequest{ID: 4}); err != nil {
		t.Fatal(err)
	}
	err = service.Delete(contract.CompensationRateDeleteRequest{ID: 4})
	refusal = appError(t, err)
	if refusal.Code != "COMPENSATION_RATE_MISSING" || refusal.Message != "Rate not found: 4" {
		t.Errorf("second delete refusal = %+v", refusal)
	}
}
