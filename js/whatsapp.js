/* =========================================================
   Motor de Lembretes & Disparo WhatsApp (Janela de 24h)
   ========================================================= */

window.WhatsAppService = (function () {
  function formatCurrency(value) {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    }).format(Number(value) || 0);
  }

  function formatDateBR(dateStr) {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }

  function formatDateTimeBR(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function sanitizePhoneBR(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('55') && digits.length >= 12) {
      return digits;
    }
    return '55' + digits;
  }

  function getAppointmentDateObj(dateStr, timeStr) {
    const [year, month, day] = String(dateStr || '').split('-').map(Number);
    const [hour, minute] = String(timeStr || '00:00').split(':').map(Number);
    if (!year || !month || !day) return null;
    return new Date(year, month - 1, day, hour || 0, minute || 0, 0, 0);
  }

  function getHoursUntil(appointment) {
    const target = getAppointmentDateObj(appointment.date, appointment.time);
    if (!target) return null;
    const diffMs = target.getTime() - Date.now();
    return diffMs / (1000 * 60 * 60);
  }

  function isWithin24hWindow(appointment) {
    if (appointment.status === 'cancelado' || appointment.status === 'concluido') {
      return false;
    }
    const hours = getHoursUntil(appointment);
    return hours !== null && hours > 0 && hours <= 24;
  }

  function formatCountdown(hoursUntil) {
    if (hoursUntil === null) return '';
    if (hoursUntil <= 0) return 'Horário já passou';
    const totalMinutes = Math.round(hoursUntil * 60);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours === 0) {
      return 'Faltam ' + minutes + 'min';
    }
    return 'Faltam ' + hours + 'h ' + String(minutes).padStart(2, '0') + 'm';
  }

  function resolveProcedureDetails(procedureIds) {
    const items = (procedureIds || [])
      .map((id) => window.SalonData.PROCEDURES.find((p) => p.id === id))
      .filter(Boolean);

    const totalPrice = items.reduce((sum, p) => sum + p.price, 0);
    const totalDuration = items.reduce((sum, p) => sum + p.duration, 0);
    const names = items.map((p) => p.name).join(', ');

    return { items, totalPrice, totalDuration, names };
  }

  function resolveProfessionalName(professionalId) {
    const prof = window.SalonData.PROFESSIONALS.find((p) => p.id === professionalId);
    return prof ? prof.name : 'Equipe do Salão';
  }

  function buildMessage(appointment, config) {
    const { names, totalPrice } = resolveProcedureDetails(appointment.procedureIds);
    const profName = resolveProfessionalName(appointment.professionalId);
    const template = (config && config.template) || window.SalonData.DEFAULT_WA_CONFIG.template;
    const salonName = (config && config.salonName) || window.SalonData.DEFAULT_WA_CONFIG.salonName;

    return template
      .replace(/\{cliente\}/g, appointment.clientName)
      .replace(/\{salao\}/g, salonName)
      .replace(/\{procedimentos\}/g, names || 'Procedimento agendado')
      .replace(/\{profissional\}/g, profName)
      .replace(/\{data\}/g, formatDateBR(appointment.date))
      .replace(/\{hora\}/g, appointment.time)
      .replace(/\{valor\}/g, formatCurrency(totalPrice));
  }

  function buildWhatsAppUrl(phone, message) {
    const cleanPhone = sanitizePhoneBR(phone);
    return 'https://wa.me/' + cleanPhone + '?text=' + encodeURIComponent(message);
  }

  /**
   * Dispara a mensagem de confirmação:
   * - Se houver Webhook configurado, faz POST JSON para a API externa.
   * - Caso contrário, abre o link oficial wa.me com a mensagem pronta.
   */
  async function dispatchReminder(appointment, config) {
    const message = buildMessage(appointment, config);
    const phone = sanitizePhoneBR(appointment.clientWhatsapp);
    const url = buildWhatsAppUrl(appointment.clientWhatsapp, message);
    const timestamp = new Date().toISOString();

    if (config && config.webhookUrl && config.webhookUrl.trim()) {
      const payload = {
        event: 'whatsapp_reminder_24h',
        appointmentId: appointment.id,
        clientName: appointment.clientName,
        phone: phone,
        date: appointment.date,
        time: appointment.time,
        message: message,
        sentAt: timestamp
      };

      try {
        const response = await fetch(config.webhookUrl.trim(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        if (!response.ok) {
          throw new Error('HTTP ' + response.status);
        }

        return {
          ok: true,
          mode: 'webhook',
          timestamp,
          message,
          url
        };
      } catch (err) {
        // Fallback seguro para wa.me se o webhook falhar ou bloquear CORS
        window.open(url, '_blank', 'noopener,noreferrer');
        return {
          ok: true,
          mode: 'wa.me-fallback',
          error: err.message,
          timestamp,
          message,
          url
        };
      }
    }

    window.open(url, '_blank', 'noopener,noreferrer');
    return {
      ok: true,
      mode: 'wa.me',
      timestamp,
      message,
      url
    };
  }

  return {
    formatCurrency,
    formatDateBR,
    formatDateTimeBR,
    sanitizePhoneBR,
    getAppointmentDateObj,
    getHoursUntil,
    isWithin24hWindow,
    formatCountdown,
    resolveProcedureDetails,
    resolveProfessionalName,
    buildMessage,
    buildWhatsAppUrl,
    dispatchReminder
  };
})();
