use cardano/transaction.{OutputReference}
use usance/binding

// Vector computed off-chain with Mesh (`serializeData` then blake2b-224). The
// off-chain code and the validator must derive the same deed name.
test deed_name_matches_the_off_chain_derivation() {
  let seed =
    OutputReference {
      transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
      output_index: 101,
    }
  binding.deed_name(seed) == #"9abc4501899d47856336737435c772c869735ddca2a2b4dd162649ba"
}
