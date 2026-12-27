/* =========================================================
   Camada Criptográfica — Web Crypto API (PBKDF2 + AES-256-GCM + RSA-OAEP)
   Protege dados em repouso no navegador (clientes, agenda e logs)
   ========================================================= */

window.SalonCrypto = (function () {
  const PBKDF2_ITERATIONS = 150000;

  function hasWebCrypto() {
    return Boolean(window.crypto && window.crypto.subtle);
  }

  function bytesToBase64(bytes) {
    let binary = '';
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) {
      binary += String.fromCharCode(arr[i]);
    }
    return btoa(binary);
  }

  function base64ToBytes(b64) {
    const binary = atob(b64);
    const arr = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      arr[i] = binary.charCodeAt(i);
    }
    return arr;
  }

  function randomBytes(length) {
    const arr = new Uint8Array(length);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < length; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return arr;
  }

  /* ---------- Fallback leve apenas quando aberto via file:// sem HTTPS ---------- */

  function fallbackHash(str, saltB64) {
    const input = saltB64 + '::' + str + '::lumiere-v2';
    let h1 = 0xdeadbeef ^ input.length;
    let h2 = 0x41c6ce57 ^ input.length;
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  }

  function fallbackXor(textBytes, keyStr, ivBytes) {
    const out = new Uint8Array(textBytes.length);
    const keyBytes = new TextEncoder().encode(keyStr);
    for (let i = 0; i < textBytes.length; i++) {
      const k = keyBytes[i % keyBytes.length] ^ ivBytes[i % ivBytes.length] ^ ((i * 31) & 0xff);
      out[i] = textBytes[i] ^ k;
    }
    return out;
  }

  /* ---------- Web Crypto API (HTTPS / localhost) ---------- */

  async function deriveMasterKeys(password, saltBytes) {
    if (!hasWebCrypto()) {
      const saltB64 = bytesToBase64(saltBytes);
      const keyStr = fallbackHash(password, saltB64);
      const verifier = fallbackHash(keyStr, 'verify-' + saltB64);
      return { mode: 'fallback', aesKey: keyStr, verifier };
    }

    const enc = new TextEncoder();
    const baseKey = await window.crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      'PBKDF2',
      false,
      ['deriveBits', 'deriveKey']
    );

    const aesKey = await window.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations: PBKDF2_ITERATIONS,
        hash: 'SHA-256'
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );

    // Deriva um verificador separado para checar senha sem expor a chave AES
    const verifierSalt = new Uint8Array(saltBytes.length + 4);
    verifierSalt.set(saltBytes);
    verifierSalt.set([0x76, 0x65, 0x72, 0x31], saltBytes.length);

    const verifierBits = await window.crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: verifierSalt,
        iterations: PBKDF2_ITERATIONS,
        hash: 'SHA-256'
      },
      baseKey,
      256
    );

    return {
      mode: 'aes-256-gcm',
      aesKey,
      verifier: bytesToBase64(new Uint8Array(verifierBits))
    };
  }

  async function encryptJSON(obj, keyBundle) {
    const plaintextBytes = new TextEncoder().encode(JSON.stringify(obj));
    const iv = randomBytes(12);

    if (!hasWebCrypto() || keyBundle.mode === 'fallback') {
      const cipher = fallbackXor(plaintextBytes, keyBundle.aesKey, iv);
      return {
        v: 2,
        alg: 'fallback-xor',
        iv: bytesToBase64(iv),
        ct: bytesToBase64(cipher)
      };
    }

    const cipherBuf = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      keyBundle.aesKey,
      plaintextBytes
    );

    return {
      v: 2,
      alg: 'AES-256-GCM',
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(cipherBuf))
    };
  }

  async function decryptJSON(envelope, keyBundle) {
    if (!envelope || !envelope.ct || !envelope.iv) {
      throw new Error('Envelope criptografado inválido.');
    }

    const iv = base64ToBytes(envelope.iv);
    const ct = base64ToBytes(envelope.ct);

    if (envelope.alg === 'fallback-xor' || !hasWebCrypto() || keyBundle.mode === 'fallback') {
      const plainBytes = fallbackXor(ct, keyBundle.aesKey, iv);
      return JSON.parse(new TextDecoder().decode(plainBytes));
    }

    const plainBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      keyBundle.aesKey,
      ct
    );

    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  /* ---------- Criptografia Assimétrica para Inbox Público (RSA-OAEP + AES-GCM) ---------- */

  async function generateInboxKeyPair(masterKeyBundle) {
    if (!hasWebCrypto() || masterKeyBundle.mode === 'fallback') {
      return {
        publicKeyJwk: null,
        encryptedPrivateKey: null
      };
    }

    const pair = await window.crypto.subtle.generateKey(
      {
        name: 'RSA-OAEP',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256'
      },
      true,
      ['encrypt', 'decrypt']
    );

    const publicKeyJwk = await window.crypto.subtle.exportKey('jwk', pair.publicKey);
    const privateKeyJwk = await window.crypto.subtle.exportKey('jwk', pair.privateKey);
    const encryptedPrivateKey = await encryptJSON(privateKeyJwk, masterKeyBundle);

    return { publicKeyJwk, encryptedPrivateKey };
  }

  async function encryptForInbox(obj, publicKeyJwk) {
    if (!hasWebCrypto() || !publicKeyJwk) {
      // Se ainda sem cofre/HTTPS, armazena ofuscado com chave efêmera até admin ingerir
      const iv = randomBytes(12);
      const raw = new TextEncoder().encode(JSON.stringify(obj));
      const masked = fallbackXor(raw, 'public-inbox-pending', iv);
      return {
        alg: 'pending-fallback',
        iv: bytesToBase64(iv),
        ct: bytesToBase64(masked)
      };
    }

    const publicKey = await window.crypto.subtle.importKey(
      'jwk',
      publicKeyJwk,
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['encrypt']
    );

    // Criptografia híbrida: chave AES aleatória para o payload + RSA-OAEP para a chave AES
    const ephemeralAes = await window.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt']
    );
    const rawAes = await window.crypto.subtle.exportKey('raw', ephemeralAes);
    const wrappedKeyBuf = await window.crypto.subtle.encrypt(
      { name: 'RSA-OAEP' },
      publicKey,
      rawAes
    );

    const iv = randomBytes(12);
    const dataBuf = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      ephemeralAes,
      new TextEncoder().encode(JSON.stringify(obj))
    );

    return {
      alg: 'RSA-OAEP+AES-256-GCM',
      ek: bytesToBase64(new Uint8Array(wrappedKeyBuf)),
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(dataBuf))
    };
  }

  async function decryptFromInbox(envelope, encryptedPrivateKey, masterKeyBundle) {
    if (envelope.alg === 'pending-fallback') {
      const iv = base64ToBytes(envelope.iv);
      const ct = base64ToBytes(envelope.ct);
      const plain = fallbackXor(ct, 'public-inbox-pending', iv);
      return JSON.parse(new TextDecoder().decode(plain));
    }

    if (!hasWebCrypto() || !encryptedPrivateKey) {
      throw new Error('Chave privada indisponível.');
    }

    const privateKeyJwk = await decryptJSON(encryptedPrivateKey, masterKeyBundle);
    const privateKey = await window.crypto.subtle.importKey(
      'jwk',
      privateKeyJwk,
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['decrypt']
    );

    const rawAesBuf = await window.crypto.subtle.decrypt(
      { name: 'RSA-OAEP' },
      privateKey,
      base64ToBytes(envelope.ek)
    );

    const ephemeralAes = await window.crypto.subtle.importKey(
      'raw',
      rawAesBuf,
      { name: 'AES-GCM' },
      false,
      ['decrypt']
    );

    const plainBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(envelope.iv) },
      ephemeralAes,
      base64ToBytes(envelope.ct)
    );

    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  return {
    hasWebCrypto,
    randomBytes,
    bytesToBase64,
    base64ToBytes,
    deriveMasterKeys,
    encryptJSON,
    decryptJSON,
    generateInboxKeyPair,
    encryptForInbox,
    decryptFromInbox
  };
})();
