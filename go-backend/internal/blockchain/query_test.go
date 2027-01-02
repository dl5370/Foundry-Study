package blockchain

import (
	"context"
	"errors"
	"math/big"
	"testing"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/types"
)

type fakeNode struct {
	header  *types.Header
	address common.Address
	hash    common.Hash
}

func (n *fakeNode) ChainID(ctx context.Context) (*big.Int, error) {
	return big.NewInt(31337), ctx.Err()
}
func (n *fakeNode) HeaderByNumber(_ context.Context, number *big.Int) (*types.Header, error) {
	if number != nil {
		return nil, errors.New("应查询最新区块")
	}
	return n.header, nil
}
func (n *fakeNode) BalanceAtHash(_ context.Context, a common.Address, h common.Hash) (*big.Int, error) {
	n.address, n.hash = a, h
	return big.NewInt(7), nil
}

func TestSnapshot(t *testing.T) {
	n := &fakeNode{header: &types.Header{Number: big.NewInt(42)}}
	addr := common.HexToAddress("0x1234")
	s, err := snapshot(t.Context(), n, addr)
	if err != nil {
		t.Fatal(err)
	}
	if s.Hash != n.header.Hash() || n.hash != s.Hash || addr != n.address || addr != s.Address || s.Height.Int64() != 42 || s.ChainID.Int64() != 31337 || s.Wei.Int64() != 7 {
		t.Fatalf("快照不一致: %+v", s)
	}
}
func TestCanceled(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	_, err := snapshot(ctx, &fakeNode{}, common.Address{})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("取消原因丢失: %v", err)
	}
}
func TestInvalidAddress(t *testing.T) {
	if _, err := Query(t.Context(), "", "0x1234"); err == nil {
		t.Fatal("短地址应被拒绝")
	}
}
