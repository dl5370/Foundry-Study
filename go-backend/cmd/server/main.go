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
	rpc := flag.String("rpc", "http://127.0.0.1:8545", "Anvil HTTP RPC 地址")
	address := flag.String("address", "", "必填：0x 开头的账户或合约地址")
	flag.Parse()
	log.SetFlags(0)
	if flag.NArg() != 0 || *address == "" {
		flag.Usage()
		log.Fatal("请使用 -address 指定查询地址")
	}
	if err := run(*rpc, *address); err != nil {
		log.Fatal(err)
	}
}

func run(rpc, address string) error {
	// 整次查询共用超时，节点不可用时及时退出。
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	s, err := blockchain.Query(ctx, rpc, address)
	if err != nil {
		return err
	}
	fmt.Printf("链 ID: %s\n区块高度: %s\n区块哈希: %s\n地址: %s\n余额: %s ETH (%s Wei)\n",
		s.ChainID, s.Height, s.Hash, s.Address, blockchain.ETH(s.Wei), s.Wei)
	return nil
}
