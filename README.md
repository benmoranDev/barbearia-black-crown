# Barbearia Black Crown — Sistema de Agendamento & PWA

Aplicação web responsiva e instalável (**PWA para Android e iOS**) com tema **Dark Vintage** desenvolvida em **HTML5, CSS3, JavaScript e Bootstrap 4.6**, criada por **BlockNeon Studio**.

## Principais Funcionalidades
- **Home com Combos & Promoções e Catálogo Completo**: Serviços de corte, barba, combos e tratamentos com fotos, valores e gradiente animado contínuo marrom vintage ao preto.
- **Páginas Exclusivas e Criptografadas por Serviço**: Cada serviço abre em `procedimento.html?p=<token>` com rota criptografada e validação de integridade.
- **Carrinho Criptografado**: Sincronizado entre páginas e integrado ao agendamento.
- **Login e Cadastro Unificados por Perfil**:
  - **Painel do Cliente**: Meus horários, perfil pessoal, cancelamento e acompanhamento de status.
  - **Painel do Proprietário / Administrador**: Cofre `IndexedDB` criptografado (`AES-256-GCM` + `PBKDF2-SHA256` + `RSA-OAEP`), confirmação de agenda, base de clientes, gestão de posts do Instagram e **Central de Disparos WhatsApp (janela de 24h)**.
- **PWA Instalável (Android & iOS)**: Manifest configurado, ícones nativos PNG (`BC • BARBER`) e Service Worker com suporte offline.

## Publicação
Publicado via **GitHub Pages** em HTTPS: `https://benmorandev.github.io/barbearia-black-crown/`
