import { networks } from "./config.js";

const { chainId, ...walletNetwork } = networks.baseSepolia;
const chainHex = `0x${chainId.toString(16)}`;

export function isWalletAddress(value) {
  return typeof value === "string" && /^0x[0-9a-f]{40}$/i.test(value) && !/^0x0{40}$/i.test(value);
}

export function mountWallet() {
  const dialog = document.querySelector("#wallet-dialog");
  const message = document.querySelector("#wallet-message");
  const requestButton = document.querySelector("#request-wallet");
  const connectButtons = document.querySelectorAll("[data-wallet-button]");
  let provider;
  let account = null;
  let currentChainId = null;

  function render() {
    const connected = account && currentChainId === chainId;
    for (const button of connectButtons) {
      button.querySelector("span").textContent = connected ? `${account.slice(0, 6)}…${account.slice(-4)}` : "Connect wallet";
      button.setAttribute("aria-label", connected ? "View connected wallet" : "Connect wallet");
      button.title = connected ? account : "Connect to Base Sepolia";
    }
    requestButton.hidden = !provider || Boolean(connected);
    requestButton.textContent = account ? "Switch to Base Sepolia" : "Connect browser wallet";
    if (connected) {
      message.textContent = `Connected to Base Sepolia as ${account}.`;
    } else if (!provider) {
      message.textContent = "Open BeatBond in a browser with an Ethereum wallet to connect to Base Sepolia.";
    } else if (account) {
      message.textContent = "Switch your wallet to Base Sepolia to continue.";
    } else {
      message.textContent = "Use your browser wallet to connect to the Base Sepolia testnet.";
    }
  }

  function updateAccounts(accounts) {
    account = isWalletAddress(accounts?.[0]) ? accounts[0] : null;
    render();
  }

  function updateChain(chain) {
    currentChainId = Number(chain);
    render();
  }

  function watchProvider() {
    if (provider || typeof window.ethereum?.request !== "function") return;
    provider = window.ethereum;
    provider.on?.("accountsChanged", updateAccounts);
    provider.on?.("chainChanged", updateChain);
    provider.on?.("disconnect", () => {
      currentChainId = null;
      updateAccounts([]);
    });
    provider.request({ method: "eth_accounts" }).then(updateAccounts).catch(() => {});
    provider.request({ method: "eth_chainId" }).then(updateChain).catch(() => {});
  }

  for (const button of connectButtons) {
    button.addEventListener("click", () => {
      watchProvider();
      render();
      dialog.showModal();
    });
  }

  requestButton.addEventListener("click", async () => {
    if (!provider || requestButton.disabled) return;
    requestButton.disabled = true;
    message.textContent = "Check your wallet to continue.";
    try {
      const accounts = await provider.request({ method: "eth_requestAccounts" });
      updateAccounts(accounts);
      if (!account) {
        message.textContent = "Choose an account in your wallet to continue.";
        return;
      }

      const chain = await provider.request({ method: "eth_chainId" });
      if (Number(chain) !== chainId) {
        const params = [{ chainId: chainHex }];
        try {
          await provider.request({ method: "wallet_switchEthereumChain", params });
        } catch (error) {
          if (error?.code !== 4902) throw error;
          await provider.request({
            method: "wallet_addEthereumChain",
            params: [{ ...walletNetwork, chainId: chainHex }],
          });
          if (Number(await provider.request({ method: "eth_chainId" })) !== chainId) {
            await provider.request({ method: "wallet_switchEthereumChain", params });
          }
        }
      }
      updateChain(await provider.request({ method: "eth_chainId" }));
      if (currentChainId === chainId && dialog.open) dialog.querySelector(".dialog-close").focus();
    } catch (error) {
      message.textContent = error?.code === 4001
        ? "Wallet request declined. You can try again."
        : "The wallet could not connect. Check that Base Sepolia is available in your wallet.";
    } finally {
      requestButton.disabled = false;
    }
  });

  watchProvider();
  render();
  return () => currentChainId === chainId ? account : null;
}
