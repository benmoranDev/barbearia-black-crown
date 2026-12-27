/* =========================================================
   Carrinho de Procedimentos & Rotas Criptografadas
   Compartilhado entre index.html e procedimento.html
   ========================================================= */

window.SalonCart = (function () {
  const CART_STORAGE_KEY = 'blackcrown_encrypted_cart_v1';
  const ROUTE_SECRET = 'BC#2026!BarberVault$RouteKey';
  const listeners = new Set();

  /* ---------- Criptografia de Token de Rota (URL-safe + Integridade) ---------- */

  function checksum(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function xorTransform(bytes, ivBytes) {
    const keyBytes = new TextEncoder().encode(ROUTE_SECRET);
    const out = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      const mask = keyBytes[i % keyBytes.length] ^ ivBytes[i % ivBytes.length] ^ ((i * 29 + 7) & 0xff);
      out[i] = bytes[i] ^ mask;
    }
    return out;
  }

  function toBase64Url(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(str) {
    let b64 = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  function encodeProcedureToken(procedureId) {
    const iv = new Uint8Array(6);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(iv);
    } else {
      for (let i = 0; i < iv.length; i++) iv[i] = Math.floor(Math.random() * 256);
    }
    const body = JSON.stringify({
      id: procedureId,
      v: 1,
      sig: checksum(procedureId + '|' + ROUTE_SECRET)
    });
    const cipher = xorTransform(new TextEncoder().encode(body), iv);
    const combined = new Uint8Array(iv.length + cipher.length);
    combined.set(iv, 0);
    combined.set(cipher, iv.length);
    return toBase64Url(combined);
  }

  function decodeProcedureToken(token) {
    try {
      if (!token || token.length < 12) return null;
      const combined = fromBase64Url(token);
      if (combined.length < 10) return null;
      const iv = combined.slice(0, 6);
      const cipher = combined.slice(6);
      const plainBytes = xorTransform(cipher, iv);
      const parsed = JSON.parse(new TextDecoder().decode(plainBytes));

      if (!parsed || !parsed.id || parsed.v !== 1) return null;
      if (parsed.sig !== checksum(parsed.id + '|' + ROUTE_SECRET)) return null;

      const exists = window.SalonData.PROCEDURES.some((p) => p.id === parsed.id);
      return exists ? parsed.id : null;
    } catch (e) {
      return null;
    }
  }

  function getProcedureUrl(procedureId) {
    return 'procedimento.html?p=' + encodeURIComponent(encodeProcedureToken(procedureId));
  }

  /* ---------- Carrinho Criptografado ---------- */

  function readCartIds() {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      if (!raw) return [];
      const combined = fromBase64Url(raw);
      if (combined.length < 8) return [];
      const iv = combined.slice(0, 6);
      const cipher = combined.slice(6);
      const parsed = JSON.parse(new TextDecoder().decode(xorTransform(cipher, iv)));
      if (!parsed || !Array.isArray(parsed.ids)) return [];
      if (parsed.sig !== checksum(parsed.ids.join(',') + '|' + ROUTE_SECRET)) return [];
      return parsed.ids.filter((id) => window.SalonData.PROCEDURES.some((p) => p.id === id));
    } catch (e) {
      return [];
    }
  }

  function writeCartIds(ids) {
    try {
      const unique = Array.from(new Set(ids));
      const iv = new Uint8Array(6);
      if (window.crypto && window.crypto.getRandomValues) {
        window.crypto.getRandomValues(iv);
      } else {
        for (let i = 0; i < iv.length; i++) iv[i] = Math.floor(Math.random() * 256);
      }
      const payload = JSON.stringify({
        ids: unique,
        sig: checksum(unique.join(',') + '|' + ROUTE_SECRET)
      });
      const cipher = xorTransform(new TextEncoder().encode(payload), iv);
      const combined = new Uint8Array(iv.length + cipher.length);
      combined.set(iv, 0);
      combined.set(cipher, iv.length);
      localStorage.setItem(CART_STORAGE_KEY, toBase64Url(combined));
      notify(unique);
    } catch (e) {
      console.warn('Falha ao salvar carrinho:', e);
    }
  }

  function notify(ids) {
    updateCartUI(ids);
    listeners.forEach((fn) => {
      try {
        fn(ids.slice());
      } catch (e) {
        // ignora
      }
    });
  }

  function getIds() {
    return readCartIds();
  }

  function hasItem(procId) {
    return readCartIds().includes(procId);
  }

  function addItem(procId) {
    const ids = readCartIds();
    if (!ids.includes(procId)) {
      ids.push(procId);
      writeCartIds(ids);
    }
    return ids;
  }

  function removeItem(procId) {
    const ids = readCartIds().filter((id) => id !== procId);
    writeCartIds(ids);
    return ids;
  }

  function toggleItem(procId) {
    if (hasItem(procId)) return removeItem(procId);
    return addItem(procId);
  }

  function setItems(ids) {
    writeCartIds(Array.isArray(ids) ? ids : []);
  }

  function clearCart() {
    writeCartIds([]);
  }

  function getSummary() {
    return window.WhatsAppService.resolveProcedureDetails(readCartIds());
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  /* ---------- UI Compartilhada do Carrinho (Navbar + Modal) ---------- */

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function updateCartUI(forcedIds) {
    const ids = Array.isArray(forcedIds) ? forcedIds : readCartIds();
    const { items, totalPrice, totalDuration } = window.WhatsAppService.resolveProcedureDetails(ids);

    const badge = document.getElementById('cartCountBadge');
    if (badge) {
      badge.textContent = String(items.length);
      badge.classList.toggle('d-none', items.length === 0);
    }

    const bodyEl = document.getElementById('cartModalBody');
    const footerEl = document.getElementById('cartModalFooter');
    if (!bodyEl || !footerEl) return;

    if (items.length === 0) {
      bodyEl.innerHTML =
        '<div class="text-center py-4 text-muted">' +
          '<i class="fas fa-shopping-bag fa-3x mb-3 opacity-50"></i>' +
          '<h6 class="mb-1">Seu carrinho está vazio</h6>' +
          '<p class="small mb-0">Explore os procedimentos e adicione seus favoritos para agendar.</p>' +
        '</div>';
      footerEl.classList.add('d-none');
      return;
    }

    footerEl.classList.remove('d-none');
    bodyEl.innerHTML =
      '<ul class="list-group list-group-flush">' +
        items
          .map(
            (p) =>
              '<li class="list-group-item px-0 d-flex align-items-center justify-content-between">' +
                '<div class="d-flex align-items-center pr-2">' +
                  '<img src="' + escapeHtml(p.image) + '" alt="' + escapeHtml(p.name) + '" class="cart-thumb mr-3">' +
                  '<div>' +
                    '<a href="' + getProcedureUrl(p.id) + '" class="font-weight-bold text-light small d-block">' + escapeHtml(p.name) + '</a>' +
                    '<small class="text-muted"><i class="far fa-clock mr-1"></i>' + p.duration + ' min • ' + window.WhatsAppService.formatCurrency(p.price) + '</small>' +
                  '</div>' +
                '</div>' +
                '<button type="button" class="btn btn-sm btn-outline-danger rounded-circle btn-cart-remove" data-id="' + p.id + '" title="Remover">' +
                  '<i class="fas fa-times"></i>' +
                '</button>' +
              '</li>'
          )
          .join('') +
      '</ul>' +
      '<div class="summary-total-box p-3 rounded mt-3 d-flex justify-content-between align-items-center">' +
        '<div>' +
          '<span class="font-weight-semibold d-block small">Total Estimado</span>' +
          '<small class="text-muted"><i class="far fa-clock mr-1"></i>' + totalDuration + ' min</small>' +
        '</div>' +
        '<span class="h5 mb-0 font-weight-bold text-accent">' + window.WhatsAppService.formatCurrency(totalPrice) + '</span>' +
      '</div>';
  }

  function bindGlobalCartEvents() {
    const openBtn = document.getElementById('btnOpenCart');
    if (openBtn) {
      openBtn.addEventListener('click', function () {
        updateCartUI();
        window.jQuery('#cartModal').modal('show');
      });
    }

    document.addEventListener('click', function (e) {
      const remBtn = e.target.closest('.btn-cart-remove');
      if (remBtn) {
        removeItem(remBtn.getAttribute('data-id'));
        return;
      }

      const clearBtn = e.target.closest('#btnClearCart');
      if (clearBtn) {
        clearCart();
        return;
      }

      const checkoutBtn = e.target.closest('#btnCartCheckout');
      if (checkoutBtn) {
        window.jQuery('#cartModal').modal('hide');
        if (typeof window.requestBookingAccess === 'function') {
          window.requestBookingAccess();
        } else {
          window.location.href = 'index.html#agendar';
        }
      }
    });

    updateCartUI();
  }

  document.addEventListener('DOMContentLoaded', bindGlobalCartEvents);

  return {
    encodeProcedureToken,
    decodeProcedureToken,
    getProcedureUrl,
    getIds,
    hasItem,
    addItem,
    removeItem,
    toggleItem,
    setItems,
    clearCart,
    getSummary,
    subscribe,
    updateCartUI
  };
})();
