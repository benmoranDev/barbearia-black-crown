/* =========================================================
   Controlador da Página Criptografada de Procedimento
   ========================================================= */

(function () {
  'use strict';

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let currentProcedure = null;

  function updateAddCartButton() {
    if (!currentProcedure) return;
    const btn = document.getElementById('btnDetailAddCart');
    const inCart = window.SalonCart.hasItem(currentProcedure.id);

    if (inCart) {
      btn.className = 'btn btn-success btn-lg rounded-pill flex-fill mr-sm-2 mb-2 mb-sm-0';
      btn.innerHTML = '<i class="fas fa-check mr-2"></i>No Carrinho (Remover)';
    } else {
      btn.className = 'btn btn-brand btn-lg rounded-pill flex-fill mr-sm-2 mb-2 mb-sm-0';
      btn.innerHTML = '<i class="fas fa-shopping-bag mr-2"></i>Adicionar ao Carrinho';
    }
  }

  function renderRelatedProcedures(excludeId) {
    const grid = document.getElementById('relatedProceduresGrid');
    const others = window.SalonData.PROCEDURES.filter((p) => p.id !== excludeId).slice(0, 3);

    grid.innerHTML = others
      .map((proc) => {
        const inCart = window.SalonCart.hasItem(proc.id);
        const url = window.SalonCart.getProcedureUrl(proc.id);
        return (
          '<div class="col-md-4 mb-4">' +
            '<div class="card procedure-card h-100">' +
              '<a href="' + url + '" class="procedure-img-wrap d-block">' +
                '<img src="' + escapeHtml(proc.image) + '" alt="' + escapeHtml(proc.name) + '" class="procedure-img" loading="lazy">' +
                '<div class="procedure-img-overlay">' +
                  '<span class="procedure-category-badge">' + escapeHtml(proc.category) + '</span>' +
                '</div>' +
              '</a>' +
              '<div class="card-body d-flex flex-column p-3">' +
                '<h6 class="font-weight-bold mb-1"><a href="' + url + '" class="text-light">' + escapeHtml(proc.name) + '</a></h6>' +
                '<small class="text-muted mb-3"><i class="far fa-clock mr-1"></i>' + proc.duration + ' min</small>' +
                '<div class="d-flex justify-content-between align-items-center mt-auto pt-2 border-top">' +
                  '<strong class="text-accent">' + window.WhatsAppService.formatCurrency(proc.price) + '</strong>' +
                  '<div>' +
                    '<a href="' + url + '" class="btn btn-light border btn-sm rounded-pill px-2 mr-1">Detalhes</a>' +
                    '<button type="button" class="btn ' + (inCart ? 'btn-success' : 'btn-outline-light') + ' btn-sm rounded-pill px-2 btn-related-cart" data-id="' + proc.id + '">' +
                      '<i class="fas ' + (inCart ? 'fa-check' : 'fa-shopping-bag') + '"></i>' +
                    '</button>' +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>'
        );
      })
      .join('');
  }

  function renderProcedureDetail(proc) {
    currentProcedure = proc;
    document.title = proc.name + ' — Barbearia Black Crown';

    document.getElementById('detailBreadcrumbName').textContent = proc.name;
    document.getElementById('detailImage').src = proc.image;
    document.getElementById('detailImage').alt = proc.name;
    document.getElementById('detailCategoryBadge').textContent = proc.category;

    const promoBadge = document.getElementById('detailPromoBadge');
    if (proc.promoLabel) {
      promoBadge.textContent = proc.promoLabel;
      promoBadge.classList.remove('d-none');
    }

    document.getElementById('detailTitle').textContent = proc.name;
    document.getElementById('detailDescription').textContent = proc.description;
    document.getElementById('detailPrice').textContent = window.WhatsAppService.formatCurrency(proc.price);
    document.getElementById('detailDuration').innerHTML =
      '<i class="far fa-clock mr-1 text-accent"></i>' + proc.duration + ' min';

    const highlights = Array.isArray(proc.highlights) ? proc.highlights : [];
    document.getElementById('detailHighlightsList').innerHTML = highlights
      .map(
        (h) =>
          '<li class="mb-2 d-flex align-items-start">' +
            '<i class="fas fa-check text-success mr-2 mt-1"></i>' +
            '<span>' + escapeHtml(h) + '</span>' +
          '</li>'
      )
      .join('');

    document.getElementById('detailCareTips').textContent =
      proc.careTips || 'Nossa equipe orienta os melhores cuidados personalizados no dia do seu atendimento.';

    const prof =
      window.SalonData.PROFESSIONALS.find((p) => p.id === proc.recommendedProfId) ||
      window.SalonData.PROFESSIONALS[1];
    document.getElementById('detailProfAvatar').src = prof.avatar;
    document.getElementById('detailProfName').textContent = prof.name.split(' (')[0];
    document.getElementById('detailProfRole').textContent = prof.role;

    document.getElementById('procedureDetailSection').classList.remove('d-none');
    updateAddCartButton();
    renderRelatedProcedures(proc.id);
  }

  document.addEventListener('DOMContentLoaded', function () {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('p');
    const procedureId = window.SalonCart.decodeProcedureToken(token);

    if (!procedureId) {
      document.getElementById('invalidTokenSection').classList.remove('d-none');
      return;
    }

    const proc = window.SalonData.PROCEDURES.find((p) => p.id === procedureId);
    if (!proc) {
      document.getElementById('invalidTokenSection').classList.remove('d-none');
      return;
    }

    renderProcedureDetail(proc);

    document.getElementById('btnDetailAddCart').addEventListener('click', function () {
      window.SalonCart.toggleItem(proc.id);
      updateAddCartButton();
    });

    document.getElementById('btnDetailBookNow').addEventListener('click', function () {
      window.SalonCart.addItem(proc.id);
      window.location.href = 'index.html#agendar';
    });

    document.getElementById('relatedProceduresGrid').addEventListener('click', function (e) {
      const btn = e.target.closest('.btn-related-cart');
      if (!btn) return;
      window.SalonCart.toggleItem(btn.getAttribute('data-id'));
      renderRelatedProcedures(proc.id);
    });

    window.SalonCart.subscribe(function () {
      updateAddCartButton();
      renderRelatedProcedures(proc.id);
    });
  });
})();
