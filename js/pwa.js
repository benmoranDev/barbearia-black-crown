/* =========================================================
   Gerenciador PWA — Instalação Nativa em Android e iOS
   ========================================================= */

(function () {
  'use strict';

  let deferredPrompt = null;
  const DISMISS_KEY = 'lumiere_pwa_banner_dismissed';

  function isStandalone() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
    );
  }

  function isIOS() {
    const ua = window.navigator.userAgent || '';
    const isAppleMobile = /iPhone|iPad|iPod/i.test(ua);
    const isIpadOS = /Macintosh/i.test(ua) && 'ontouchend' in document;
    return isAppleMobile || isIpadOS;
  }

  function isAndroid() {
    return /Android/i.test(window.navigator.userAgent || '');
  }

  function isSecureOrLocalhost() {
    const proto = window.location.protocol;
    const host = window.location.hostname;
    return proto === 'https:' || host === 'localhost' || host === '127.0.0.1';
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (!isSecureOrLocalhost()) return;

    window.addEventListener('load', function () {
      navigator.serviceWorker
        .register('./sw.js')
        .then(function (reg) {
          console.info('Service Worker PWA ativo:', reg.scope);
        })
        .catch(function (err) {
          console.warn('Falha ao registrar Service Worker:', err);
        });
    });
  }

  function hideInstallUI() {
    const navBtn = document.getElementById('btnInstallAppNav');
    const banner = document.getElementById('pwaInstallBanner');
    if (navBtn) navBtn.classList.add('d-none');
    if (banner) banner.classList.add('d-none');
  }

  function showInstallBannerIfAllowed() {
    if (isStandalone()) return;
    if (sessionStorage.getItem(DISMISS_KEY) === '1') return;

    const banner = document.getElementById('pwaInstallBanner');
    const bannerText = document.getElementById('pwaBannerText');
    if (!banner) return;

    if (isIOS()) {
      bannerText.textContent = 'Adicione à Tela de Início no iPhone/iPad para usar como app nativo.';
    } else if (deferredPrompt) {
      bannerText.textContent = 'Instale o app no seu celular para abrir em tela cheia e receber alertas 24h.';
    } else {
      return;
    }

    banner.classList.remove('d-none');
  }

  function openInstallGuideModal() {
    const fileWarning = document.getElementById('pwaFileProtocolNotice');
    const iosTab = document.getElementById('pwaIosBlock');
    const androidTab = document.getElementById('pwaAndroidBlock');
    const nativeBtnWrap = document.getElementById('pwaNativePromptWrap');

    if (fileWarning) {
      if (window.location.protocol === 'file:') {
        fileWarning.classList.remove('d-none');
      } else {
        fileWarning.classList.add('d-none');
      }
    }

    if (nativeBtnWrap) {
      if (deferredPrompt) nativeBtnWrap.classList.remove('d-none');
      else nativeBtnWrap.classList.add('d-none');
    }

    // Destaca o bloco do sistema operacional atual
    if (iosTab && androidTab) {
      iosTab.classList.toggle('border-accent-highlight', isIOS());
      androidTab.classList.toggle('border-accent-highlight', isAndroid() || !isIOS());
    }

    window.jQuery('#pwaInstallModal').modal('show');
  }

  async function triggerInstall() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      deferredPrompt = null;
      if (choice && choice.outcome === 'accepted') {
        hideInstallUI();
      }
      return;
    }
    openInstallGuideModal();
  }

  document.addEventListener('DOMContentLoaded', function () {
    registerServiceWorker();

    if (isStandalone()) {
      document.documentElement.classList.add('pwa-standalone');
      hideInstallUI();
      return;
    }

    const navBtn = document.getElementById('btnInstallAppNav');
    const bannerBtn = document.getElementById('btnInstallBannerAction');
    const dismissBtn = document.getElementById('btnDismissPwaBanner');
    const modalNativeBtn = document.getElementById('btnModalNativeInstall');

    if (navBtn) navBtn.addEventListener('click', triggerInstall);
    if (bannerBtn) bannerBtn.addEventListener('click', triggerInstall);
    if (modalNativeBtn) {
      modalNativeBtn.addEventListener('click', function () {
        window.jQuery('#pwaInstallModal').modal('hide');
        triggerInstall();
      });
    }
    if (dismissBtn) {
      dismissBtn.addEventListener('click', function () {
        sessionStorage.setItem(DISMISS_KEY, '1');
        const banner = document.getElementById('pwaInstallBanner');
        if (banner) banner.classList.add('d-none');
      });
    }

    // Captura evento nativo de instalação (Android / Chrome / Edge)
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredPrompt = e;
      if (navBtn) navBtn.classList.remove('d-none');
      setTimeout(showInstallBannerIfAllowed, 2500);
    });

    // No iOS (Safari), não existe beforeinstallprompt; exibe o banner guia após 3s
    if (isIOS()) {
      setTimeout(showInstallBannerIfAllowed, 3000);
    }

    window.addEventListener('appinstalled', function () {
      deferredPrompt = null;
      hideInstallUI();
    });
  });
})();
