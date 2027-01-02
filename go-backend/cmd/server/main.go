// 第一阶段只做一次只读查询，结束后退出，不启动 HTTP 服务。
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"time"

	"github.com/dl5370/Foundry-Study/go-backend/internal/blockchain"
)

func main() {
	withOwner := flag.Bool("owner", false, "同时调用目标合约的 owner()")
	rpcURL := flag.String("rpc", "http://127.0.0.1:8545", "Anvil HTTP RPC 地址")
	address := flag.String("address", "", "必填：0x 开头的账户或合约地址")
	flag.Parse()
	log.SetFlags(0)
	if flag.NArg() != 0 || *address == "" {
		flag.Usage()
		log.Fatal("请使用 -address 指定查询地址")
	}
	if err := runBalanceQuery(*rpcURL, *address, *withOwner); err != nil {
		log.Fatal(err)
	}
}

func runBalanceQuery(rpcURL, address string, withOwner bool) error {
	// 整次查询共用超时，节点不可用时及时退出。
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	snapshot, err := blockchain.FetchSnapshot(ctx, rpcURL, address, withOwner)
	if err != nil {
		return err
	}
	// [MVP 2.3] 全部读取成功后输出。
	fmt.Printf("链 ID: %s\n区块高度: %s\n区块哈希: %s\n地址: %s\n余额: %s ETH (%s Wei)\n",
		snapshot.ChainID, snapshot.Height, snapshot.Hash, snapshot.Address, blockchain.ETH(snapshot.Wei), snapshot.Wei)
	if snapshot.Owner != nil {
		fmt.Printf("owner(): %s\n", snapshot.Owner.Hex())
	}
	return nil
}
