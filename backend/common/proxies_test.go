package common

import "testing"

func TestTrustedProxyRanges(t *testing.T) {
	ranges, bad := TrustedProxyRanges(" 10.0.0.0/8, 192.168.1.10 ,::1, not-an-ip, ")
	if len(ranges) != 3 || len(bad) != 1 || bad[0] != "not-an-ip" {
		t.Fatalf("ranges %v bad %v", ranges, bad)
	}
	if ranges[1].String() != "192.168.1.10/32" || ranges[2].String() != "::1/128" {
		t.Fatalf("single addresses: %v", ranges)
	}
	if ranges, _ := TrustedProxyRanges(""); len(ranges) != 0 {
		t.Fatal("nothing configured must trust no proxy")
	}
}
