// Package arch holds the Go import-graph architecture gate (#736). It is pure standard library;
// the test drives it over the real module graph from `go list -json ./...` and over synthetic
// graphs that prove each forbidden edge fails and allowed edges pass.
package arch

import (
	"sort"
	"strings"
)

// ModulePath is the Go module path at app/.
const ModulePath = "github.com/marcelorodrigo/duty-tracker/app"

const (
	decimalPackage       = "github.com/shopspring/decimal"
	sqliteDriverPrefix   = "modernc.org/sqlite"
	wailsApplicationPath = "github.com/wailsapp/wails/v3/pkg/application"
)

// Package is the subset of `go list -json` this gate inspects.
type Package struct {
	ImportPath   string   `json:"ImportPath"`
	Imports      []string `json:"Imports"`
	TestImports  []string `json:"TestImports"`
	XTestImports []string `json:"XTestImports"`
}

// Violation is one forbidden import edge.
type Violation struct {
	Rule string
	From string
	To   string
}

func (v Violation) String() string {
	return v.Rule + ": " + v.From + " -> " + v.To
}

// Check returns every forbidden edge in the module graph, sorted for deterministic output.
func Check(packages []Package) []Violation {
	var violations []Violation
	for _, pkg := range packages {
		for _, imported := range allImports(pkg) {
			if imported == pkg.ImportPath {
				continue
			}
			violations = append(violations, checkImport(pkg.ImportPath, imported)...)
		}
	}

	sort.Slice(violations, func(i, j int) bool {
		left := violations[i]
		right := violations[j]
		if left.Rule != right.Rule {
			return left.Rule < right.Rule
		}
		if left.From != right.From {
			return left.From < right.From
		}
		return left.To < right.To
	})

	return violations
}

func allImports(pkg Package) []string {
	seen := make(map[string]bool)
	var imports []string
	for _, group := range [][]string{pkg.Imports, pkg.TestImports, pkg.XTestImports} {
		for _, imported := range group {
			if seen[imported] {
				continue
			}
			seen[imported] = true
			imports = append(imports, imported)
		}
	}

	return imports
}

func checkImport(from, to string) []Violation {
	var violations []Violation
	add := func(rule string) {
		violations = append(violations, Violation{Rule: rule, From: from, To: to})
	}

	if rule := layerViolation(from, to); rule != "" {
		add(rule)
	}
	if !inLayer(from, "store") && isSQLiteDriver(to) {
		add("only-store-imports-sqlite")
	}
	if !isShell(from) && isWailsApplication(to) {
		add("only-shell-imports-wails-application")
	}

	return violations
}

type layerRule struct {
	layer   string
	rule    string
	allowed func(to string) bool
}

var layerRules = []layerRule{
	{layer: "contract", rule: "contract-leaf", allowed: isStdlib},
	{layer: "domain", rule: "domain-leaf", allowed: func(to string) bool {
		return isStdlib(to) || to == decimalPackage
	}},
	{layer: "usecase", rule: "usecase-layering", allowed: func(to string) bool {
		return isStdlib(to) || inLayer(to, "domain") || inLayer(to, "contract")
	}},
	{layer: "gateway", rule: "gateway-layering", allowed: func(to string) bool {
		return isStdlib(to) || inLayer(to, "domain") || inLayer(to, "contract")
	}},
	{layer: "ipc", rule: "ipc-layering", allowed: func(to string) bool {
		return isStdlib(to) || inLayer(to, "domain") || inLayer(to, "contract") || inLayer(to, "usecase")
	}},
}

func layerViolation(from, to string) string {
	for _, rule := range layerRules {
		if !inLayer(from, rule.layer) {
			continue
		}
		if rule.allowed(to) {
			return ""
		}
		return rule.rule
	}

	return ""
}

func inLayer(importPath, layer string) bool {
	base := ModulePath + "/internal/" + layer

	return importPath == base || strings.HasPrefix(importPath, base+"/")
}

func isShell(importPath string) bool {
	return importPath == ModulePath || inLayer(importPath, "desktop")
}

func isSQLiteDriver(importPath string) bool {
	return importPath == sqliteDriverPrefix || strings.HasPrefix(importPath, sqliteDriverPrefix+"/")
}

func isWailsApplication(importPath string) bool {
	return importPath == wailsApplicationPath || strings.HasPrefix(importPath, wailsApplicationPath+"/")
}

// isStdlib uses the Go convention that standard-library import paths have no dot in their first
// segment; module and third-party paths do.
func isStdlib(importPath string) bool {
	first := importPath
	if slash := strings.IndexByte(importPath, '/'); slash >= 0 {
		first = importPath[:slash]
	}

	return first != "" && !strings.Contains(first, ".")
}
