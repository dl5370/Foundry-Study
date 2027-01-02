package blockchain

import (
	"context"
	"fmt"
	"math/big"
	"strings"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/types"
	"github.com/ethereum/go-ethereum/ethclient"
)

type Snapshot struct {
	Owner                *common.Address
	ChainID, Height, Wei *big.Int
	Hash                 common.Hash
	Address              common.Address
}

// 只声明查询需要的能力，单测可以替换真实节点。
type reader interface {
	ChainID(context.Context) (*big.Int, error)
	HeaderByNumber(context.Context, *big.Int) (*types.Header, error)
	BalanceAtHash(context.Context, common.Address, common.Hash) (*big.Int, error)
}

func Query(ctx context.Context, url, address string) (Snapshot, error) {
	return FetchSnapshot(ctx, url, address, false)
}

// FetchSnapshot 可在同一个节点和区块上额外读取合约所有者。
func FetchSnapshot(ctx context.Context, url, address string, withOwner bool) (Snapshot, error) {
	if !strings.HasPrefix(address, "0x") || !common.IsHexAddress(address) {
		return Snapshot{}, fmt.Errorf("地址必须为 0x 加 40 位十六进制字符")
	}
	client, err := ethclient.DialContext(ctx, url)
	if err != nil {
		return Snapshot{}, fmt.Errorf("连接 RPC: %w", err)
	}
	defer client.Close()
	// [MVP 2.1] 先确定查询的区块和余额。
	result, err := snapshot(ctx, client, common.HexToAddress(address))
	if err != nil || !withOwner {
		return result, err
	}
	// [MVP 2.2] 仅在显式请求时读取合约所有者。
	owner, err := fetchOwner(ctx, client, result.Address, result.Hash)
	if err != nil {
		return Snapshot{}, err
	}
	result.Owner = &owner
	return result, nil
}

func snapshot(ctx context.Context, c reader, addr common.Address) (Snapshot, error) {
	id, err := c.ChainID(ctx)
	if err != nil {
		return Snapshot{}, fmt.Errorf("查询链 ID: %w", err)
	}
	header, err := c.HeaderByNumber(ctx, nil)
	if err != nil {
		return Snapshot{}, fmt.Errorf("查询最新区块: %w", err)
	}
	// 固定区块哈希，避免查询期间出新块导致余额和区块信息错位。
	hash := header.Hash()
	amount, err := c.BalanceAtHash(ctx, addr, hash)
	if err != nil {
		return Snapshot{}, fmt.Errorf("查询区块 %s 的余额: %w", hash, err)
	}
	return Snapshot{ChainID: id, Height: header.Number, Wei: amount, Hash: hash, Address: addr}, nil
}
