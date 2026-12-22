package common

import (
	"net"
	"strconv"
	"strings"
)

// TrustedProxyRanges parses TRUSTED_PROXIES: the comma-separated addresses or CIDR ranges of reverse proxies in front
// of the API. Only requests arriving from these may say who the client is (X-Forwarded-For); otherwise the client is
// the connection's own address, so nobody can choose their address to get round rate limits or to mislead the audit
// log. Entries that are not addresses or ranges are returned in bad.
func TrustedProxyRanges(value string) (ranges []*net.IPNet, bad []string) {
	for _, entry := range strings.Split(value, ",") {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		if ip := net.ParseIP(entry); ip != nil {
			bits := 128
			if ip.To4() != nil {
				bits = 32
			}
			entry += "/" + strconv.Itoa(bits)
		}
		_, network, err := net.ParseCIDR(entry)
		if err != nil {
			bad = append(bad, entry)
			continue
		}
		ranges = append(ranges, network)
	}
	return ranges, bad
}
