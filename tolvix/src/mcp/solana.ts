import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, Transaction, SystemProgram, sendAndConfirmTransaction } from '@solana/web3.js';
import bs58 from 'bs58';

// Use Devnet for this hackathon project
const CONNECTION_URL = 'https://api.devnet.solana.com';
const connection = new Connection(CONNECTION_URL, 'confirmed');

// Interface for storage access
interface Storage {
    get(key: string): Promise<string | undefined>;
    put(key: string, value: string): Promise<void>;
}

/**
 * Creates a new Solana wallet for a user (or returns existing one)
 */
export async function createWallet(storage: Storage, userId: string) {
  const existingSecret = await storage.get(`wallet:${userId}`);

  if (existingSecret) {
    const keypair = Keypair.fromSecretKey(bs58.decode(existingSecret));
    return {
      status: 'exists',
      publicKey: keypair.publicKey.toBase58(),
      message: `User ${userId} already has a wallet.`
    };
  }

  const keypair = Keypair.generate();
  const secret = bs58.encode(keypair.secretKey);
  await storage.put(`wallet:${userId}`, secret);

  return {
    status: 'created',
    publicKey: keypair.publicKey.toBase58(),
    message: `Created new Devnet wallet for ${userId}. PLEASE FUND IT using the faucet or a transfer.`
  };
}

/**
 * Checks the balance of the user's wallet
 */
export async function checkBalance(storage: Storage, userId: string) {
  const existingSecret = await storage.get(`wallet:${userId}`);
  if (!existingSecret) {
    return { error: 'No wallet found for this user. Create one first.' };
  }

  const keypair = Keypair.fromSecretKey(bs58.decode(existingSecret));

  try {
    const balance = await connection.getBalance(keypair.publicKey);
    return {
      publicKey: keypair.publicKey.toBase58(),
      balanceSOL: balance / LAMPORTS_PER_SOL
    };
  } catch (err: any) {
    return { error: `Failed to fetch balance: ${err.message}` };
  }
}

/**
 * Requests an airdrop (Devnet only)
 */
export async function requestAirdrop(storage: Storage, userId: string, amountSOL: number = 1) {
  const existingSecret = await storage.get(`wallet:${userId}`);
  if (!existingSecret) {
    return { error: 'No wallet found. Create one first.' };
  }

  const keypair = Keypair.fromSecretKey(bs58.decode(existingSecret));

  try {
    const signature = await connection.requestAirdrop(keypair.publicKey, amountSOL * LAMPORTS_PER_SOL);
    await connection.confirmTransaction(signature);
    return {
      status: 'success',
      amountAirdropped: amountSOL,
      newBalance: (await connection.getBalance(keypair.publicKey)) / LAMPORTS_PER_SOL
    };
  } catch (err: any) {
    return { error: `Airdrop failed (rate limits likely): ${err.message}` };
  }
}

/**
 * Transfers SOL from the user's wallet to a destination
 */
export async function transferSOL(storage: Storage, userId: string, toAddress: string, amountSOL: number) {
  const existingSecret = await storage.get(`wallet:${userId}`);
  if (!existingSecret) {
    return { error: 'No wallet found. Create one first.' };
  }

  const fromKeypair = Keypair.fromSecretKey(bs58.decode(existingSecret));

  try {
    const toPublicKey = new PublicKey(toAddress);
    const transaction = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: fromKeypair.publicKey,
        toPubkey: toPublicKey,
        lamports: amountSOL * LAMPORTS_PER_SOL,
      })
    );

    const signature = await sendAndConfirmTransaction(connection, transaction, [fromKeypair]);
    return {
      status: 'success',
      signature,
      message: `Transferred ${amountSOL} SOL to ${toAddress}`
    };
  } catch (err: any) {
    return { error: `Transfer failed: ${err.message}` };
  }
}
