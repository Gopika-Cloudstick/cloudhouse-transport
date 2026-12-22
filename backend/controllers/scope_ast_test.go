package controllers

import (
	"go/ast"
	"go/parser"
	"go/printer"
	"go/token"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestEveryQueryIsScoped is the static half of the tenancy guard (the integration isolation tests are the other half).
// Every GORM call chain in this package that starts from config.DB, tx or db must either go through ForBusiness or
// carry a "// scope: <reason>" comment on one of its lines (or the line above) saying why it is safe: the shared
// users table, a child row reached only through a scoped parent, a raw query that filters on @business, or a helper
// whose caller passes a scoped query. A new query without either fails here, so it gets looked at before it ships.
func TestEveryQueryIsScoped(t *testing.T) {
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	fset := token.NewFileSet()
	checked := 0
	for _, name := range files {
		if strings.HasSuffix(name, "_test.go") || name == "scope.go" {
			continue
		}
		source, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		lines := strings.Split(string(source), "\n")
		file, err := parser.ParseFile(fset, name, source, parser.ParseComments)
		if err != nil {
			t.Fatal(err)
		}
		inner := map[ast.Node]bool{}
		ast.Inspect(file, func(n ast.Node) bool {
			call, ok := n.(*ast.CallExpr)
			if !ok {
				return true
			}
			// Preload(..., func(db *gorm.DB) *gorm.DB {...}) only orders the children of a query checked on its own.
			if sel, ok := call.Fun.(*ast.SelectorExpr); ok && sel.Sel.Name == "Preload" {
				for _, arg := range call.Args {
					if _, ok := arg.(*ast.FuncLit); ok {
						ast.Inspect(arg, func(m ast.Node) bool {
							if inside, ok := m.(*ast.CallExpr); ok {
								inner[inside] = true
							}
							return true
						})
					}
				}
			}
			// Mark the calls this chain is built on, so only the outermost call of a chain is checked.
			for x := call.Fun; ; {
				sel, ok := x.(*ast.SelectorExpr)
				if !ok {
					break
				}
				next, ok := sel.X.(*ast.CallExpr)
				if !ok {
					break
				}
				inner[next] = true
				x = next.Fun
			}
			if inner[call] || !rootedAtDB(call) {
				return true
			}
			text := exprText(fset, call)
			if strings.Contains(text, ".Transaction(") {
				return true // the queries inside the transaction are checked on their own
			}
			checked++
			if strings.Contains(text, "ForBusiness(") {
				return true
			}
			start, end := fset.Position(call.Pos()).Line, fset.Position(call.End()).Line
			for line := start - 1; line <= end; line++ {
				if line >= 1 && line <= len(lines) && strings.Contains(lines[line-1], "// scope:") {
					return true
				}
			}
			t.Errorf("%s:%d: query is not limited to a business (use ForBusiness, or add a // scope: reason): %s",
				name, start, firstLine(text))
			return true
		})
	}
	if checked < 50 {
		t.Fatalf("only %d queries found; the scan is not seeing the controllers", checked)
	}
}

// rootedAtDB reports whether the call chain starts from config.DB or a *gorm.DB variable named tx or db.
func rootedAtDB(call *ast.CallExpr) bool {
	var x ast.Expr = call
	for {
		switch v := x.(type) {
		case *ast.CallExpr:
			x = v.Fun
		case *ast.SelectorExpr:
			if id, ok := v.X.(*ast.Ident); ok && id.Name == "config" && v.Sel.Name == "DB" {
				return true
			}
			x = v.X
		case *ast.Ident:
			return v.Name == "tx" || v.Name == "db"
		default:
			return false
		}
	}
}

func exprText(fset *token.FileSet, node ast.Node) string {
	var out strings.Builder
	_ = printer.Fprint(&out, fset, node)
	return out.String()
}

func firstLine(text string) string {
	if i := strings.IndexByte(text, '\n'); i >= 0 {
		return text[:i] + " …"
	}
	return text
}
