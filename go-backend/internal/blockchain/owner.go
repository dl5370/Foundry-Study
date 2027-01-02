package blockchain

import (
	"context"
	"fmt"

	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"
)

type contractReader interface {
	CallContractAtHash(context.Context, ethereum.CallMsg, common.Hash) ([]byte, error)
}

func fetchOwner(ctx context.Context, client contractReader, addr common.Address, hash common.Hash) (common.Address, error) {
	// [MVP 2.2.1] 无参函数的调用数据只有签名哈希的前四个字节。
	msg := ethereum.CallMsg{To: &addr, Data: crypto.Keccak256([]byte("owner()"))[:4]}
	data, err := client.CallContractAtHash(ctx, msg, hash)
	if err != nil {
		return common.Address{}, fmt.Errorf("调用 owner(): %w", err)
	}
	// [MVP 2.2.2] ABI 地址占 32 字节，前 12 字节必须为零。
	return parseOwner(data)
}

func parseOwner(data []byte) (common.Address, error) {
	if len(data) != 32 {
		return common.Address{}, fmt.Errorf("owner() 返回长度错误：%d 字节，请检查合约地址", len(data))
	}
	for _, b := range data[:12] {
		if b != 0 {
			return common.Address{}, fmt.Errorf("owner() 返回地址填充错误")
		}
	}
	return common.BytesToAddress(data[12:]), nil
}
