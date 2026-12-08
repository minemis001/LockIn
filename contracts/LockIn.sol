// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title LockIn: Agree, Record, Verify
/// @notice Menyimpan hash bukti transaksi beserta waktu pencatatan.
/// Hanya hash yang disimpan, tidak ada data pribadi di blockchain.
contract LockIn {
    address public admin;

    // hash => waktu dicatat (0 berarti belum pernah dicatat)
    mapping(bytes32 => uint256) private waktuCatat;
    uint256 public jumlahCatatan;

    event Dicatat(bytes32 indexed hash, uint256 waktu, address indexed oleh);
    event AdminDiganti(address indexed lama, address indexed baru);

    modifier hanyaAdmin() {
        require(msg.sender == admin, "Hanya pengelola");
        _;
    }

    constructor() {
        admin = msg.sender;
    }

    /// @notice Catat hash baru. Hanya pengelola. Hash ganda ditolak.
    function catat(bytes32 hash) external hanyaAdmin {
        require(hash != bytes32(0), "Hash kosong");
        require(waktuCatat[hash] == 0, "Hash sudah tercatat");

        waktuCatat[hash] = block.timestamp;
        jumlahCatatan++;

        emit Dicatat(hash, block.timestamp, msg.sender);
    }

    /// @notice Cek apakah hash pernah dicatat, dan kapan.
    /// @return ada true jika tercatat
    /// @return waktu timestamp pencatatan (0 jika tidak ada)
    function verifikasi(bytes32 hash) external view returns (bool ada, uint256 waktu) {
        waktu = waktuCatat[hash];
        ada = waktu != 0;
    }

    /// @notice Pindahkan hak pengelola ke alamat lain.
    function gantiAdmin(address baru) external hanyaAdmin {
        require(baru != address(0), "Alamat tidak valid");
        emit AdminDiganti(admin, baru);
        admin = baru;
    }
}