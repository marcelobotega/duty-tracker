package arch

import (
	"bytes"
	"encoding/json"
	"io"
	"os/exec"
	"path/filepath"
	"reflect"
	"sort"
	"testing"
)

func loadModuleGraph(t *testing.T) []Package {
	t.Helper()
	root, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		t.Fatal(err)
	}

	cmd := exec.Command("go", "list", "-json", "./...")
	cmd.Dir = root
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		t.Fatalf("go list -json ./...: %v\n%s", err, stderr.String())
	}

	decoder := json.NewDecoder(&stdout)
	var packages []Package
	for {
		var pkg Package
		err := decoder.Decode(&pkg)
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatalf("decode go list output: %v", err)
		}
		packages = append(packages, pkg)
	}

	if len(packages) == 0 {
		t.Fatal("go list returned no packages")
	}

	return packages
}

func TestModuleArchitectureRules(t *testing.T) {
	t.Run("the real module graph has no forbidden edges", func(t *testing.T) {
		packages := loadModuleGraph(t)
		found := map[string]bool{}
		for _, pkg := range packages {
			found[pkg.ImportPath] = true
		}
		for _, required := range []string{
			ModulePath,
			ModulePath + "/internal/contract",
			ModulePath + "/internal/domain",
		} {
			if !found[required] {
				t.Errorf("go list output is missing %s", required)
			}
		}

		violations := Check(packages)
		if len(violations) != 0 {
			for _, violation := range violations {
				t.Errorf("architecture violation: %s", violation)
			}
		}
	})
}

func TestArchitectureRulesProveForbiddenAndAllowedEdges(t *testing.T) {
	allowed := []Package{
		{ImportPath: ModulePath + "/internal/contract", Imports: []string{"fmt", "regexp"}},
		{ImportPath: ModulePath + "/internal/domain", Imports: []string{"time", decimalPackage}},
		{
			ImportPath: ModulePath + "/internal/usecase",
			Imports:    []string{"fmt", ModulePath + "/internal/domain", ModulePath + "/internal/contract"},
		},
		{
			ImportPath: ModulePath + "/internal/gateway",
			Imports:    []string{"net/http", ModulePath + "/internal/domain", ModulePath + "/internal/contract"},
		},
		{
			ImportPath: ModulePath + "/internal/ipc",
			Imports:    []string{"context", ModulePath + "/internal/domain", ModulePath + "/internal/contract", ModulePath + "/internal/usecase"},
		},
		{ImportPath: ModulePath + "/internal/store", Imports: []string{"database/sql", sqliteDriverPrefix}},
		{
			ImportPath: ModulePath,
			Imports:    []string{wailsApplicationPath, ModulePath + "/internal/contract"},
		},
		{ImportPath: ModulePath + "/internal/desktop", Imports: []string{wailsApplicationPath}},
	}

	if violations := Check(allowed); len(violations) != 0 {
		t.Fatalf("allowed edges produced violations: %v", violations)
	}

	forbidden := []struct {
		name string
		pkg  Package
		want Violation
	}{
		{
			"contract imports internal",
			Package{ImportPath: ModulePath + "/internal/contract", Imports: []string{ModulePath + "/internal/domain"}},
			Violation{"contract-leaf", ModulePath + "/internal/contract", ModulePath + "/internal/domain"},
		},
		{
			"contract imports third-party",
			Package{ImportPath: ModulePath + "/internal/contract", Imports: []string{decimalPackage}},
			Violation{"contract-leaf", ModulePath + "/internal/contract", decimalPackage},
		},
		{
			"domain imports adapter",
			Package{ImportPath: ModulePath + "/internal/domain", Imports: []string{ModulePath + "/internal/store"}},
			Violation{"domain-leaf", ModulePath + "/internal/domain", ModulePath + "/internal/store"},
		},
		{
			"domain imports contract",
			Package{ImportPath: ModulePath + "/internal/domain", Imports: []string{ModulePath + "/internal/contract"}},
			Violation{"domain-leaf", ModulePath + "/internal/domain", ModulePath + "/internal/contract"},
		},
		{
			"usecase imports store",
			Package{ImportPath: ModulePath + "/internal/usecase", Imports: []string{ModulePath + "/internal/store"}},
			Violation{"usecase-layering", ModulePath + "/internal/usecase", ModulePath + "/internal/store"},
		},
		{
			"usecase imports gateway",
			Package{ImportPath: ModulePath + "/internal/usecase", Imports: []string{ModulePath + "/internal/gateway"}},
			Violation{"usecase-layering", ModulePath + "/internal/usecase", ModulePath + "/internal/gateway"},
		},
		{
			"gateway imports store",
			Package{ImportPath: ModulePath + "/internal/gateway", Imports: []string{ModulePath + "/internal/store"}},
			Violation{"gateway-layering", ModulePath + "/internal/gateway", ModulePath + "/internal/store"},
		},
		{
			"ipc imports store",
			Package{ImportPath: ModulePath + "/internal/ipc", Imports: []string{ModulePath + "/internal/store"}},
			Violation{"ipc-layering", ModulePath + "/internal/ipc", ModulePath + "/internal/store"},
		},
		{
			"sqlite outside store",
			Package{ImportPath: ModulePath + "/internal/other", Imports: []string{sqliteDriverPrefix}},
			Violation{"only-store-imports-sqlite", ModulePath + "/internal/other", sqliteDriverPrefix},
		},
		{
			"sqlite subpackage outside store",
			Package{ImportPath: ModulePath + "/internal/other", Imports: []string{sqliteDriverPrefix + "/lib"}},
			Violation{"only-store-imports-sqlite", ModulePath + "/internal/other", sqliteDriverPrefix + "/lib"},
		},
		{
			"wails application outside shell",
			Package{ImportPath: ModulePath + "/internal/other", Imports: []string{wailsApplicationPath}},
			Violation{"only-shell-imports-wails-application", ModulePath + "/internal/other", wailsApplicationPath},
		},
		{
			"forbidden edge in a test import",
			Package{ImportPath: ModulePath + "/internal/domain", TestImports: []string{ModulePath + "/internal/store"}},
			Violation{"domain-leaf", ModulePath + "/internal/domain", ModulePath + "/internal/store"},
		},
	}

	for _, tc := range forbidden {
		t.Run(tc.name, func(t *testing.T) {
			graph := append([]Package(nil), allowed...)
			graph = append(graph, tc.pkg)
			var got []Violation
			for _, violation := range Check(graph) {
				if violation.From == tc.pkg.ImportPath {
					got = append(got, violation)
				}
			}
			sort.Slice(got, func(i, j int) bool { return got[i].Rule < got[j].Rule })
			if !reflect.DeepEqual(got, []Violation{tc.want}) {
				t.Fatalf("violations = %v, want [%v]", got, tc.want)
			}
		})
	}
}
