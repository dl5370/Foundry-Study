// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

/*
 * ============================================================================
 * 合约间转账学习示例（由浅入深）
 *
 *   阶段 1  EOA  -> 合约   : 调用 payable 函数，携带 msg.value 存入 ETH
 *   阶段 2  合约 -> EOA    : call{value: x}("") 把 ETH 转出
 *   阶段 3  合约 -> 合约   : 合约 A 调用合约 B 的 payable 函数（msg.sender 是 A）
 *   阶段 4  裸转账         : 合约 B 的 receive() 接收没有任何数据的 ETH 转账
 *   阶段 5  ERC20 转账     : token.transfer() 把 ERC20 从合约转给另一个地址
 *   阶段 6  ERC20 授权划转 : approve() + transferFrom()，先授权再让接收方划走
 *   阶段 7  提现与权限     : onlyOwner + 失败处理（目标拒绝收款、余额不足等）
 *
 * 两个合约的分工：
 *   FundSender   —— 有钱的“付款方”，负责发起各种转账
 *   FundReceiver —— 收钱的“收款方”，负责接收、记账，并允许 owner 提现
 * ============================================================================
 */

/// @dev 只声明本文件用到的 ERC20 接口，方便初学者看清用到了哪些方法
interface IERC20Transfer {
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
    function approve(address spender, uint256 value) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

/// @title FundSender 付款方合约
/// @notice 演示合约如何把 ETH / ERC20 转给其他地址（EOA 或合约）
contract FundSender {
    event ETHSent(address indexed to, uint256 amount);
    event ERC20Sent(address indexed token, address indexed to, uint256 amount);

    /// @notice 让本合约可以接收 ETH（例如测试里 vm.deal 之外的真实转入）
    receive() external payable {}

    /// @notice 阶段 2：用低级 call 向任意地址转 ETH
    /// @dev 推荐做法：call 会返回 bool，必须检查；失败要 revert，否则 ETH 可能“丢了”
    function sendETH(address payable to, uint256 amount) external returns (bool) {
        require(address(this).balance >= amount, "insufficient ETH");
        (bool ok,) = to.call{value: amount}("");
        require(ok, "ETH transfer failed");
        emit ETHSent(to, amount);
        return true;
    }

    /// @notice 阶段 3：直接调用接收合约的 payable 函数
    /// @dev 此时接收合约里的 msg.sender 是 FundSender 的地址，而不是调用者
    function depositTo(FundReceiver receiver, uint256 amount) external {
        require(address(this).balance >= amount, "insufficient ETH");
        receiver.depositETH{value: amount}();
        emit ETHSent(address(receiver), amount);
    }

    /// @notice 阶段 5：调用 ERC20 的 transfer，把 token 转给目标地址
    /// @dev ERC20 的 transfer 返回 bool（有的实现不返回），这里按规范检查返回值
    function sendERC20(IERC20Transfer token, address to, uint256 amount) external returns (bool) {
        require(token.balanceOf(address(this)) >= amount, "insufficient token");
        bool ok = token.transfer(to, amount);
        require(ok, "ERC20 transfer failed");
        emit ERC20Sent(address(token), to, amount);
        return true;
    }

    /// @notice 阶段 6：先 approve 接收合约，再让接收合约用 transferFrom 把 token 划走
    /// @dev 两步缺一不可：没有 approve，transferFrom 会因 allowance 不足而失败
    function depositERC20To(FundReceiver receiver, IERC20Transfer token, uint256 amount) external {
        require(token.balanceOf(address(this)) >= amount, "insufficient token");
        require(token.approve(address(receiver), amount), "approve failed");
        receiver.depositERC20(token, amount);
        emit ERC20Sent(address(token), address(receiver), amount);
    }

    function ethBalance() external view returns (uint256) {
        return address(this).balance;
    }
}

/// @title FundReceiver 收款方合约
/// @notice 演示如何接收 ETH / ERC20、记录资金来源，并由 owner 提现
contract FundReceiver {
    address public owner;
    uint256 public totalETHReceived;
    /// @notice 每个地址累计存入了多少 ETH
    mapping(address => uint256) public ethDeposits;
    /// @notice token => 存款人 => 累计存入的 ERC20 数量
    mapping(address => mapping(address => uint256)) public tokenDeposits;

    event Received(address indexed from, uint256 amount);
    event TokenReceived(address indexed token, address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);
    event TokenWithdrawn(address indexed token, address indexed to, uint256 amount);

    constructor() {
        owner = msg.sender;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    /// @notice 阶段 1：EOA 或合约显式调用这个函数存 ETH
    /// @dev payable 才能接收 msg.value；msg.sender 是调用方（合约调用时就是合约地址）
    function depositETH() external payable {
        require(msg.value > 0, "zero value");
        _record(msg.sender, msg.value);
    }

    /// @notice 阶段 4：对方直接转账且不带任何数据时，会进入 receive()
    receive() external payable {
        _record(msg.sender, msg.value);
    }

    /// @notice 阶段 6：调用方必须先 approve 本合约，这里才能把 token 划过来
    function depositERC20(IERC20Transfer token, uint256 amount) external {
        require(amount > 0, "zero amount");
        bool ok = token.transferFrom(msg.sender, address(this), amount);
        require(ok, "ERC20 transferFrom failed");
        tokenDeposits[address(token)][msg.sender] += amount;
        emit TokenReceived(address(token), msg.sender, amount);
    }

    /// @notice 阶段 7：只有 owner 能把合约里的 ETH 转出
    function withdrawETH(address payable to, uint256 amount) external onlyOwner {
        require(address(this).balance >= amount, "insufficient ETH");
        (bool ok,) = to.call{value: amount}("");
        require(ok, "ETH withdraw failed");
        emit Withdrawn(to, amount);
    }

    /// @notice 阶段 7：只有 owner 能把合约里的 ERC20 转出
    function withdrawERC20(IERC20Transfer token, address to, uint256 amount) external onlyOwner {
        bool ok = token.transfer(to, amount);
        require(ok, "ERC20 withdraw failed");
        emit TokenWithdrawn(address(token), to, amount);
    }

    function ethBalance() external view returns (uint256) {
        return address(this).balance;
    }

    /// @dev 内部函数：把一次 ETH 入金记到账上（from 是真正付钱的人/合约）
    function _record(address from, uint256 amount) internal {
        totalETHReceived += amount;
        ethDeposits[from] += amount;
        emit Received(from, amount);
    }
}
