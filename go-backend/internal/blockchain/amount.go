package blockchain

import (
	"math/big"
	"strings"
)

// ETH 将非负 Wei 金额精确显示为 ETH，避免 float64 丢失末尾的 1 Wei。
func ETH(wei *big.Int) string {
	digits := wei.String()
	if len(digits) <= 18 {
		digits = strings.Repeat("0", 19-len(digits)) + digits
	}
	split := len(digits) - 18
	return strings.TrimRight(strings.TrimRight(digits[:split]+"."+digits[split:], "0"), ".")
}
