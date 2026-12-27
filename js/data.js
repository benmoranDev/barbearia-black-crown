/* =========================================================
   Catálogo de Serviços, Fotos, Barbeiros, Clientes Demo & Social
   Barbearia Black Crown
   ========================================================= */

window.SalonData = (function () {
  const PROCEDURES = [
    {
      id: 'corte-degrade',
      name: 'Corte Degradê / Fade Navalhado',
      category: 'Cortes',
      price: 55.0,
      duration: 40,
      popular: true,
      promoLabel: 'Terça do Degradê',
      recommendedProfId: 'lucas-andrade',
      image: 'https://images.unsplash.com/photo-1599351431202-1e0f0137899a?auto=format&fit=crop&w=800&q=80',
      description: 'Fade preciso (low, mid ou high) finalizado na navalha com lavagem e pomada matte.',
      highlights: [
        'Degradê milimétrico na zero ou navalha',
        'Lavagem refrescante com shampoo mentolado',
        'Finalização com pomada efeito seco ou brilho leve'
      ],
      careTips: 'Para manter o degradê sempre limpo, recomendamos manutenção a cada 15 a 20 dias.'
    },
    {
      id: 'corte-social',
      name: 'Corte Social / Clássico na Tesoura',
      category: 'Cortes',
      price: 50.0,
      duration: 35,
      popular: false,
      promoLabel: '',
      recommendedProfId: 'lucas-andrade',
      image: 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=800&q=80',
      description: 'Corte executivo clássico 100% na tesoura com visagismo e acabamento impecável.',
      highlights: [
        'Alinhamento clássico adaptado ao formato do rosto',
        'Acabamento suave na nuca e costeletas',
        'Lavagem e secagem modelada inclusas'
      ],
      careTips: 'Use um pente fino e pomada leve para manter o alinhamento durante todo o dia.'
    },
    {
      id: 'barba-toalha',
      name: 'Barba Completa com Toalha Quente',
      category: 'Barba',
      price: 45.0,
      duration: 35,
      popular: true,
      promoLabel: 'Ritual Toalha Quente',
      recommendedProfId: 'diego-ferreira',
      image: 'https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=800&q=80',
      description: 'Barboterapia tradicional com toalha quente aromática, navalha e bálsamo hidratante.',
      highlights: [
        'Preparação com óleo pré-barba e toalha quente relaxante',
        'Alinhamento preciso de bochecha e pescoço na navalha',
        'Loção pós-barba calmante e balm nutritivo'
      ],
      careTips: 'Aplique óleo de barba diariamente após o banho para manter os fios macios.'
    },
    {
      id: 'combo-black-crown',
      name: 'Combo Corte + Barba + Sobrancelha',
      category: 'Combos',
      price: 90.0,
      duration: 70,
      popular: true,
      promoLabel: 'Combo Mais Pedido',
      recommendedProfId: 'lucas-andrade',
      image: 'https://images.unsplash.com/photo-1585747860715-2ba37e788b70?auto=format&fit=crop&w=800&q=80',
      description: 'Experiência completa Black Crown: corte personalizado, barboterapia e design de sobrancelha.',
      highlights: [
        'Corte degradê ou clássico completo + lavagem',
        'Barba completa com ritual de toalha quente',
        'Limpeza e alinhamento natural de sobrancelha na navalha'
      ],
      careTips: 'Aproveite uma bebida cortesia durante o seu ritual completo na barbearia.'
    },
    {
      id: 'pigmentacao-barba',
      name: 'Pigmentação / Camuflagem de Barba',
      category: 'Barba',
      price: 40.0,
      duration: 25,
      popular: false,
      promoLabel: '',
      recommendedProfId: 'diego-ferreira',
      image: 'https://images.unsplash.com/photo-1517832606299-7ae9b720a186?auto=format&fit=crop&w=800&q=80',
      description: 'Preenchimento natural de falhas e realce do desenho da barba com acabamento discreto.',
      highlights: [
        'Tonalidade ajustada exatamente à cor natural dos fios',
        'Realce de contornos sem aspecto artificial',
        'Durabilidade média de 7 a 12 dias'
      ],
      careTips: 'Evite esfregar a região pigmentada com esponjas ou esfoliantes nas primeiras 24h.'
    },
    {
      id: 'platinado-nevou',
      name: 'Platinado / Nevou Masculino',
      category: 'Tratamentos',
      price: 160.0,
      duration: 120,
      popular: true,
      promoLabel: 'Estilo VIP',
      recommendedProfId: 'matheus-costa',
      image: 'https://images.unsplash.com/photo-1622286342621-4bd786c2447c?auto=format&fit=crop&w=800&q=80',
      description: 'Descoloração global com proteção de couro cabeludo, matização gelo e hidratação.',
      highlights: [
        'Proteção do couro cabeludo antes da descoloração',
        'Matização perolada ou branco gelo sem amarelado',
        'Máscara reconstrutora pós-química inclusa'
      ],
      careTips: 'Use shampoo matizador roxo 1 vez por semana para preservar o tom platinado.'
    },
    {
      id: 'selagem-masculina',
      name: 'Selagem / Alisamento Masculino',
      category: 'Tratamentos',
      price: 110.0,
      duration: 60,
      popular: false,
      promoLabel: '',
      recommendedProfId: 'matheus-costa',
      image: 'https://images.unsplash.com/photo-1593702288056-7927b442d0fa?auto=format&fit=crop&w=800&q=80',
      description: 'Redução de volume e controle de frizz sem formol para facilitar a modelagem diária.',
      highlights: [
        'Fórmula orgânica suave sem cheiro forte',
        'Alinhamento natural dos fios com brilho saudável',
        'Facilita pentear em segundos todos os dias'
      ],
      careTips: 'Evite lavar o cabelo nas primeiras 24 horas após a aplicação.'
    },
    {
      id: 'limpeza-black-mask',
      name: 'Limpeza de Pele & Black Mask',
      category: 'Tratamentos',
      price: 55.0,
      duration: 40,
      popular: false,
      promoLabel: '',
      recommendedProfId: 'diego-ferreira',
      image: 'https://images.unsplash.com/photo-1512690459411-b9245aed614b?auto=format&fit=crop&w=800&q=80',
      description: 'Esfoliação facial, vapor de ozônio, máscara negra removedora de cravos e hidratação.',
      highlights: [
        'Higienização profunda e remoção de oleosidade',
        'Máscara negra para desobstrução dos poros',
        'Finalização com gel calmante e protetor hidratante'
      ],
      careTips: 'Excelente para fazer junto ao Combo Corte + Barba a cada 30 dias.'
    },
    {
      id: 'pezinho-sobrancelha',
      name: 'Acabamento / Pezinho + Sobrancelha',
      category: 'Combos',
      price: 25.0,
      duration: 20,
      popular: false,
      promoLabel: '',
      recommendedProfId: 'matheus-costa',
      image: 'https://images.unsplash.com/photo-1532710093739-9470acff878f?auto=format&fit=crop&w=800&q=80',
      description: 'Manutenção rápida dos contornos na navalha e alinhamento natural das sobrancelhas.',
      highlights: [
        'Contorno limpo na nuca, orelhas e costeletas',
        'Design masculino de sobrancelha sem afinar demais',
        'Atendimento ágil em 20 minutos'
      ],
      careTips: 'Ideal para manter o visual alinhado entre um corte e outro.'
    }
  ];

  const PROFESSIONALS = [
    {
      id: 'qualquer',
      name: 'Qualquer barbeiro disponível',
      role: 'Equipe Black Crown',
      avatar: 'https://images.unsplash.com/photo-1585747860715-2ba37e788b70?auto=format&fit=crop&w=300&q=80'
    },
    {
      id: 'lucas-andrade',
      name: 'Lucas Andrade (Master Barber • Fade)',
      role: 'Master Barber',
      avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=300&q=80'
    },
    {
      id: 'diego-ferreira',
      name: 'Diego Ferreira (Barboterapia & Navalha)',
      role: 'Especialista em Barba',
      avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=300&q=80'
    },
    {
      id: 'matheus-costa',
      name: 'Matheus Costa (Platinado & Selagem)',
      role: 'Barber Stylist',
      avatar: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=300&q=80'
    }
  ];

  const SOCIAL_GALLERY = [
    {
      id: 'ig-1',
      type: 'Promoção',
      image: 'https://images.unsplash.com/photo-1585747860715-2ba37e788b70?auto=format&fit=crop&w=800&q=80',
      tag: '🔥 Combo Black Crown',
      caption: 'Corte Degradê + Barba com Toalha Quente + Sobrancelha por apenas R$ 90! Garanta seu horário pelo app.',
      hashtags: '#BarbeariaBlackCrown #ComboBarbearia #Fade',
      publishedAt: 'Há 2 horas',
      likes: 318,
      procedureId: 'combo-black-crown',
      postUrl: 'https://instagram.com/barbeariablackcrown',
      handle: '@barbeariablackcrown'
    },
    {
      id: 'ig-2',
      type: 'Novidade',
      image: 'https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=800&q=80',
      tag: '✨ Ritual Toalha Quente',
      caption: 'Novos óleos essenciais amadeirados no nosso ritual de barboterapia. Relaxamento máximo e pele protegida.',
      hashtags: '#Barboterapia #ToalhaQuente #BarbaPerfeita',
      publishedAt: 'Ontem',
      likes: 245,
      procedureId: 'barba-toalha',
      postUrl: 'https://instagram.com/barbeariablackcrown',
      handle: '@barbeariablackcrown'
    },
    {
      id: 'ig-3',
      type: 'Transformação',
      image: 'https://images.unsplash.com/photo-1599351431202-1e0f0137899a?auto=format&fit=crop&w=800&q=80',
      tag: '💈 Mid Fade Navalhado',
      caption: 'Transição limpa, acabamento na navalha e textura natural no topo. Respeito em cada detalhe!',
      hashtags: '#MidFade #BarberLife #CorteMasculino',
      publishedAt: 'Há 2 dias',
      likes: 412,
      procedureId: 'corte-degrade',
      postUrl: 'https://instagram.com/barbeariablackcrown',
      handle: '@barbeariablackcrown'
    },
    {
      id: 'ig-4',
      type: 'Promoção',
      image: 'https://images.unsplash.com/photo-1622286342621-4bd786c2447c?auto=format&fit=crop&w=800&q=80',
      tag: '⚡ Nevou / Platinado VIP',
      caption: 'Platinado branco gelo com tratamento reconstrutor incluso. Horários especiais para esta sexta e sábado!',
      hashtags: '#Nevou #PlatinadoMasculino #BlackCrown',
      publishedAt: 'Há 3 dias',
      likes: 279,
      procedureId: 'platinado-nevou',
      postUrl: 'https://instagram.com/barbeariablackcrown',
      handle: '@barbeariablackcrown'
    }
  ];

  const SOCIAL_LINKS = {
    instagram: 'https://instagram.com/barbeariablackcrown',
    facebook: 'https://facebook.com/barbeariablackcrown',
    tiktok: 'https://tiktok.com/@barbeariablackcrown',
    pinterest: 'https://pinterest.com/barbeariablackcrown',
    whatsappSalon: '5511999990000'
  };

  const TIME_SLOTS = [
    '09:00', '10:00', '11:00', '12:00',
    '13:00', '14:00', '15:00', '16:00',
    '17:00', '18:00', '19:00', '20:00'
  ];

  const DEFAULT_WA_CONFIG = {
    salonName: 'Barbearia Black Crown',
    webhookUrl: '',
    template:
      'Fala, {cliente}! 💈\n' +
      'Passando para confirmar seu horário na *{salao}* (lembrete de 24h):\n\n' +
      '✂️ Serviço(s): {procedimentos}\n' +
      '🧔 Barbeiro: {profissional}\n' +
      '📅 Data: {data} às {hora}\n' +
      '💰 Valor: {valor}\n\n' +
      'Responda *SIM* para confirmar sua presença ou avise se precisar reagendar. Te esperamos!'
  };

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function formatDateInput(dateObj) {
    return (
      dateObj.getFullYear() +
      '-' +
      pad(dateObj.getMonth() + 1) +
      '-' +
      pad(dateObj.getDate())
    );
  }

  function createDemoClients() {
    const now = Date.now();
    return [
      {
        id: 'cli-demo-1',
        name: 'Gabriel Henrique',
        whatsapp: '(11) 98765-4321',
        email: 'gabriel.h@email.com',
        birthDate: '1994-04-12',
        hairType: 'Liso / Curto',
        notes: 'Mid fade na zero, gosta da barba bem desenhada.',
        createdAt: new Date(now - 28 * 24 * 60 * 60 * 1000).toISOString()
      },
      {
        id: 'cli-demo-2',
        name: 'Thiago Ribeiro',
        whatsapp: '(11) 97654-3210',
        email: 'thiago.rib@email.com',
        birthDate: '1991-08-25',
        hairType: 'Ondulado / Médio',
        notes: 'Faz Combo Corte + Barba a cada 15 dias.',
        createdAt: new Date(now - 20 * 24 * 60 * 60 * 1000).toISOString()
      },
      {
        id: 'cli-demo-3',
        name: 'Bruno Carvalho',
        whatsapp: '(11) 99123-4567',
        email: 'bruno.c@email.com',
        birthDate: '1989-11-08',
        hairType: 'Crespo / Fade',
        notes: 'Prefere atendimento no final da tarde.',
        createdAt: new Date(now - 14 * 24 * 60 * 60 * 1000).toISOString()
      },
      {
        id: 'cli-demo-4',
        name: 'Felipe Martins',
        whatsapp: '(11) 98444-1122',
        email: 'felipe.m@email.com',
        birthDate: '1996-01-19',
        hairType: 'Liso / Médio',
        notes: 'Corte clássico na tesoura + limpeza de pele.',
        createdAt: new Date(now - 9 * 24 * 60 * 60 * 1000).toISOString()
      },
      {
        id: 'cli-demo-5',
        name: 'André Luiz',
        whatsapp: '(11) 99555-8877',
        email: 'andre.luiz@email.com',
        birthDate: '1992-06-30',
        hairType: 'Ondulado / Curto',
        notes: 'Cliente VIP — toalha quente com óleo de eucalipto.',
        createdAt: new Date(now - 4 * 24 * 60 * 60 * 1000).toISOString()
      }
    ];
  }

  function createDemoAppointments() {
    const now = new Date();
    const in14h = new Date(now.getTime() + 14 * 60 * 60 * 1000);
    const hour14 = Math.min(Math.max(in14h.getHours(), 9), 19);

    const in20h = new Date(now.getTime() + 20 * 60 * 60 * 1000);
    const hour20 = Math.min(Math.max(in20h.getHours(), 10), 20);

    const in3Days = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    return [
      {
        id: 'ag-demo-1',
        clientId: 'cli-demo-1',
        clientName: 'Gabriel Henrique',
        clientWhatsapp: '(11) 98765-4321',
        procedureIds: ['combo-black-crown'],
        professionalId: 'lucas-andrade',
        date: formatDateInput(in14h),
        time: pad(hour14) + ':00',
        notes: 'Mid fade navalhado + barba completa.',
        status: 'pendente',
        reminder24hSent: false,
        reminder24hSentAt: null,
        confirmedAt: null,
        createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString()
      },
      {
        id: 'ag-demo-2',
        clientId: 'cli-demo-2',
        clientName: 'Thiago Ribeiro',
        clientWhatsapp: '(11) 97654-3210',
        procedureIds: ['corte-degrade', 'barba-toalha'],
        professionalId: 'diego-ferreira',
        date: formatDateInput(in20h),
        time: pad(hour20) + ':00',
        notes: 'Toalha quente + balm amadeirado.',
        status: 'confirmado',
        reminder24hSent: true,
        reminder24hSentAt: new Date(now.getTime() - 40 * 60 * 1000).toISOString(),
        confirmedAt: new Date(now.getTime() - 25 * 60 * 1000).toISOString(),
        createdAt: new Date(now.getTime() - 26 * 60 * 60 * 1000).toISOString()
      },
      {
        id: 'ag-demo-3',
        clientId: 'cli-demo-3',
        clientName: 'Bruno Carvalho',
        clientWhatsapp: '(11) 99123-4567',
        procedureIds: ['platinado-nevou'],
        professionalId: 'matheus-costa',
        date: formatDateInput(in3Days),
        time: '16:00',
        notes: '',
        status: 'pendente',
        reminder24hSent: false,
        reminder24hSentAt: null,
        confirmedAt: null,
        createdAt: new Date(now.getTime() - 5 * 60 * 60 * 1000).toISOString()
      },
      {
        id: 'ag-demo-4',
        clientId: 'cli-demo-4',
        clientName: 'Felipe Martins',
        clientWhatsapp: '(11) 98444-1122',
        procedureIds: ['corte-social', 'limpeza-black-mask'],
        professionalId: 'lucas-andrade',
        date: formatDateInput(yesterday),
        time: '11:00',
        notes: 'Atendimento concluído com sucesso.',
        status: 'concluido',
        reminder24hSent: true,
        reminder24hSentAt: new Date(now.getTime() - 48 * 60 * 60 * 1000).toISOString(),
        confirmedAt: new Date(now.getTime() - 40 * 60 * 60 * 1000).toISOString(),
        createdAt: new Date(now.getTime() - 72 * 60 * 60 * 1000).toISOString()
      }
    ];
  }

  return {
    PROCEDURES,
    PROFESSIONALS,
    SOCIAL_GALLERY,
    SOCIAL_LINKS,
    TIME_SLOTS,
    DEFAULT_WA_CONFIG,
    formatDateInput,
    createDemoClients,
    createDemoAppointments
  };
})();
