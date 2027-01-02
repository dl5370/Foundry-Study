package blockchain

import (
	"context"
	"errors"
	"testing"

	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/common"
)

type ownerRPC struct {
	msg    ethereum.CallMsg
	hash   common.Hash
	result []byte
	err    error
}

func (r *ownerRPC) CallContractAtHash(_ context.Context, msg ethereum.CallMsg, hash common.Hash) ([]byte, error) {
	r.msg, r.hash = msg, hash
	return r.result, r.err
}

func TestFetchOwner(t *testing.T) {
	addr := common.HexToAddress("0x1234")
	hash := common.HexToHash("0x42")
	want := common.HexToAddress("0xabcd")
	rpc := &ownerRPC{result: common.LeftPadBytes(want.Bytes(), 32)}
	got, err := fetchOwner(t.Context(), rpc, addr, hash)
	if err != nil || got != want || rpc.msg.To == nil || *rpc.msg.To != addr || rpc.hash != hash || common.Bytes2Hex(rpc.msg.Data) != "8da5cb5b" {
		t.Fatalf("调用参数或结果不符: %+v %v %v", rpc, got, err)
	}
}
func TestFetchOwnerInvalidResult(t *testing.T) {
	for _, data := range [][]byte{nil, make([]byte, 31), make([]byte, 33), append([]byte{1}, make([]byte, 31)...)} {
		if _, err := fetchOwner(t.Context(), &ownerRPC{result: data}, common.Address{}, common.Hash{}); err == nil {
			t.Errorf("接受了非法返回值 %x", data)
		}
	}
}
func TestFetchOwnerRPCError(t *testing.T) {
	_, err := fetchOwner(t.Context(), &ownerRPC{err: context.DeadlineExceeded}, common.Address{}, common.Hash{})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatal(err)
	}
}
