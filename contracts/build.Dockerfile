FROM docker.io/stellar/stellar-cli:28.0.0@sha256:3901802ef2324ff9563a50995279818ca4b98938b45e1dab0e1e7c5d69adb5a9 AS compiler
RUN rustup toolchain install 1.95.0 --profile minimal --target wasm32v1-none --no-self-update
ENV RUSTUP_TOOLCHAIN=1.95.0
WORKDIR /workspace
COPY crates/core/ crates/core/
COPY --chown=stellar:stellar contracts/ contracts/
RUN rustc --version | grep '^rustc 1\.95\.0 ' && stellar contract build --locked --manifest-path contracts/Cargo.toml

FROM scratch
COPY --from=compiler /workspace/contracts/target/wasm32v1-none/release/datarelay_registry.wasm /workspace/contracts/target/wasm32v1-none/release/datarelay_freight.wasm /workspace/contracts/target/wasm32v1-none/release/datarelay_reader.wasm /
