// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

interface IERC20 {
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

contract MultiSigWallet {
    event Deposit(address indexed sender, uint256 amount);
    event ERC20Deposit(address indexed token, address indexed sender, uint256 amount);
    event SubmitTransaction(uint256 indexed txId, address indexed token, address indexed to, uint256 value, bytes data);
    event ConfirmTransaction(address indexed owner, uint256 indexed txId);
    event RevokeConfirmation(address indexed owner, uint256 indexed txId);
    event ExecuteTransaction(uint256 indexed txId);
    event ConfirmationThresholdReached(uint256 indexed txId, uint256 numConfirmations); // 新增：达到阈值时触发

    address[] public owners;
    mapping(address => bool) public isOwner;
    uint256 public required;

    struct Transaction {
        address token; // address(0) for ETH, otherwise ERC20
        address to;
        uint256 value;
        bytes data;
        bool executed;
        uint256 numConfirmations;
    }

    Transaction[] public transactions;
    mapping(uint256 => mapping(address => bool)) public confirmations;

    modifier onlyOwner() {
        require(isOwner[msg.sender], "not owner");
        _;
    }

    modifier txExists(uint256 _txId) {
        require(_txId < transactions.length, "tx does not exist");
        _;
    }

    modifier notExecuted(uint256 _txId) {
        require(!transactions[_txId].executed, "tx already executed");
        _;
    }

    modifier notConfirmed(uint256 _txId) {
        require(!confirmations[_txId][msg.sender], "tx already confirmed");
        _;
    }

    constructor(address[] memory _owners, uint256 _required) {
        require(_owners.length > 0, "owners required");
        require(_required > 0 && _required <= _owners.length, "invalid required number");
        for (uint256 i = 0; i < _owners.length; i++) {
            address owner = _owners[i];
            require(owner != address(0), "invalid owner");
            require(!isOwner[owner], "owner not unique");
            isOwner[owner] = true;
            owners.push(owner);
        }
        required = _required;
    }

    receive() external payable {
        emit Deposit(msg.sender, msg.value);
    }

    function submitTransaction(address token, address to, uint256 value, bytes memory data) public onlyOwner {
        uint256 txId = transactions.length;
        transactions.push(
            Transaction({token: token, to: to, value: value, data: data, executed: false, numConfirmations: 0})
        );
        emit SubmitTransaction(txId, token, to, value, data);
    }

    function confirmTransaction(uint256 txId) public onlyOwner txExists(txId) notExecuted(txId) notConfirmed(txId) {
        confirmations[txId][msg.sender] = true;
        transactions[txId].numConfirmations += 1;
        emit ConfirmTransaction(msg.sender, txId);

        // 新增：检查是否达到阈值，如果达到则发出事件通知
        if (transactions[txId].numConfirmations == required) {
            emit ConfirmationThresholdReached(txId, transactions[txId].numConfirmations);
        }
    }

    function revokeConfirmation(uint256 txId) public onlyOwner txExists(txId) notExecuted(txId) {
        require(confirmations[txId][msg.sender], "tx not confirmed");
        confirmations[txId][msg.sender] = false;
        transactions[txId].numConfirmations -= 1;
        emit RevokeConfirmation(msg.sender, txId);
    }

    function executeTransaction(uint256 txId) public onlyOwner txExists(txId) notExecuted(txId) {
        Transaction storage txn = transactions[txId];
        require(txn.numConfirmations >= required, "cannot execute tx");
        txn.executed = true;
        if (txn.token == address(0)) {
            // ETH
            (bool success,) = txn.to.call{value: txn.value}(txn.data);
            require(success, "eth tx failed");
        } else {
            // ERC20
            require(IERC20(txn.token).transfer(txn.to, txn.value), "erc20 tx failed");
        }
        emit ExecuteTransaction(txId);
    }

    // 查询函数
    function getOwners() public view returns (address[] memory) {
        return owners;
    }

    function getTransactionCount() public view returns (uint256) {
        return transactions.length;
    }

    function getTransaction(uint256 txId)
        public
        view
        returns (address token, address to, uint256 value, bytes memory data, bool executed, uint256 numConfirmations)
    {
        Transaction storage txn = transactions[txId];
        return (txn.token, txn.to, txn.value, txn.data, txn.executed, txn.numConfirmations);
    }

    /// @notice 返回指定交易已确认的 owner 列表
    function getConfirmations(uint256 _txId) public view returns (address[] memory) {
        require(_txId < transactions.length, "tx does not exist");
        uint256 count = 0;
        // 先统计确认数以便分配数组
        for (uint256 i = 0; i < owners.length; i++) {
            if (confirmations[_txId][owners[i]]) {
                count++;
            }
        }
        address[] memory confirmed = new address[](count);
        uint256 idx = 0;
        for (uint256 i = 0; i < owners.length; i++) {
            if (confirmations[_txId][owners[i]]) {
                confirmed[idx] = owners[i];
                idx++;
            }
        }
        return confirmed;
    }

    /// @notice Check if transaction is ready to be executed (threshold reached)
    function isTransactionReady(uint256 _txId) public view returns (bool) {
        require(_txId < transactions.length, "tx does not exist");
        return transactions[_txId].numConfirmations >= required && !transactions[_txId].executed;
    }
}
