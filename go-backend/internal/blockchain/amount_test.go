package blockchain

import (
	"math/big"
	"testing"
)

func TestETH(t *testing.T) {
	for in, want := range map[string]string{
		"0": "0", "1": "0.000000000000000001", "1000000000000000000": "1", "2500000000000000000": "2.5", "10000000000000000000001": "10000.000000000000000001",
	} {
		n, _ := new(big.Int).SetString(in, 10)
		if got := ETH(n); got != want {
			t.Errorf("ETH(%s) = %s, want %s", in, got, want)
		}
	}
}
