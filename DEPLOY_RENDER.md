# Publicar o PS Cloud Controle no Render

## Atenção sobre o SQLite no plano gratuito

O plano gratuito do Render usa armazenamento temporário. O sistema abre normalmente, mas alterações no banco SQLite podem ser perdidas quando o serviço reiniciar ou receber um novo deploy.

Para demonstração e testes, pode usar assim. Para uso definitivo, utilize um disco persistente em um plano pago ou migre o banco para PostgreSQL.

## 1. Enviar o projeto ao GitHub

Crie um repositório vazio no GitHub e envie todo o conteúdo desta pasta para a raiz do repositório.

## 2. Criar o serviço no Render

1. Entre no Render.
2. Clique em **New > Web Service**.
3. Conecte o repositório do GitHub.
4. O Render deve reconhecer o arquivo `render.yaml`.
5. Confirme a criação do serviço.

Configuração manual, caso seja solicitada:

- Runtime: Node
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check Path: `/health`
- Plano: Free

## 3. Acesso inicial

Usuário: `admin`

Senha: `admin123`

Altere essa senha após o primeiro acesso.

## Disco persistente futuramente

Em um plano com disco persistente, monte o disco em `/var/data` e configure:

- `DB_PATH=/var/data/pscloud.db`
- `BACKUP_DIR=/var/data/backups`
