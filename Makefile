.PHONY: all anchor-build anchor-test anchor-deploy npm-install app-install app-build app-dev bundlr-deploy wallet-create wallet-airdrop get-devnet-wallet verify

all: verify

anchor-build:
	anchor build

anchor-test: npm-install
	anchor test --provider.cluster localnet

QUICKNODE_URL = https://sly-crimson-vineyard.solana-devnet.quiknode.pro/ebc0d4cabbcb92a9e0e622407f8735a36c4db3ae/

anchor-deploy:
	ANCHOR_PROVIDER_URL=$(QUICKNODE_URL) anchor deploy

npm-install:
	npm install

app-install:
	npm run app:install

app-build:
	npm run app:build

app-dev:
	npm run app:dev

bundlr-deploy:
	npm run bundlr:deploy

wallet-create:
	npm run wallet:create

wallet-airdrop:
	npm run wallet:create:airdrop

get-devnet-wallet: npm-install
	npm run wallet:create:airdrop -- --cluster devnet --endpoint $(QUICKNODE_URL) --sol 10 --out ~/.config/solana/hello-devnet.json

verify:
	npm run verify
