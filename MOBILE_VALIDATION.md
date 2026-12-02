# DubAI PRO — validação móvel de cortes

Data: 2026-12-02. Produção não foi alterada.

## Implementado

- Cortes de 120–240 segundos, com opções de 2, 3 e 4 minutos. Fontes abaixo de 120 segundos são rejeitadas sem loop, desaceleração ou preenchimento.
- Limites aplicados no motor compartilhado, no fallback acústico, na API (`422 SOURCE_TOO_SHORT_FOR_TWO_MINUTE_CLIPS`) e novamente antes da exportação.
- Priorização pelo score e remoção de cortes excessivamente sobrepostos. O modo automático renderiza somente o melhor corte primeiro.
- Reconhecimento de fala permanece interno. Não há painel de transcrição; o usuário vê e edita somente as legendas dos cortes.
- Legendas de cortes longos são processadas em blocos de áudio de até 120 segundos e reunidas com timestamps absolutos.
- Removidos os caminhos que substituíam a fonte por thumbnail, voz sintetizada ou vídeo-demo.
- Exportação vertical real em 720×1280, wake lock durante a renderização e liberação ao terminar.
- MP4 H.264/AAC é usado somente quando esses encoders são suportados. Caso contrário, a saída WebM VP9/Opus recebe extensão, MIME e rótulo correspondentes; não há renomeação de contêiner.
- Ponte segura para o YTDLnis por compartilhamento de URL, sem extras `COMMAND` ou `BACKGROUND`.
- PWA com share target de vídeo. O service worker guarda temporariamente até 150 MB em cache local e remove o arquivo após importá-lo. Arquivos maiores usam o seletor do sistema.

## Testes automatizados

- `npm test`: **145/145 testes passaram**.
- Cobertura inclui limites de 119/120/180/240 segundos, duração real declarada, deduplicação, API 422, sincronização por palavra, cortes de 180 segundos em dois blocos de transcrição, ausência de fallback sintético, MIME real e share target.

## Renderização real no navegador

Os fixtures são arquivos de teste explícitos, não vídeos apresentados como conteúdo do usuário. A resposta de curadoria/transcrição foi controlada no teste de render; portanto, este teste não valida a qualidade de um provedor real de fala.

### Fonte WebM/VP9/Opus — Chromium móvel emulado

- Fonte: 121,008 s, 640×360, 10.979.667 bytes.
- Corte selecionado: 0–120 s, score controlado 93.
- Download: WebM VP9/Opus, 720×1280, aproximadamente 48 MB.
- FFprobe: 119,999648 s; áudio Opus estéreo a 48 kHz.
- FFmpeg decodificou vídeo e áudio até o fim com log de erro vazio.
- Áudio medido: média −14,2 dB, pico −11,1 dB.
- Um frame extraído confirmou vídeo reenquadrado, banner e legenda queimada.

### Fonte MP4/H.264/AAC — Google Chrome móvel emulado

- Fonte: 121 s, 640×360, 8.238.121 bytes; ingestão H.264/AAC validada.
- Corte selecionado e renderizado: 120 s.
- Este Linux oferece H.264 encode, mas não AAC encode nem MediaRecorder H.264/AAC. A contingência produziu corretamente WebM VP9/Opus em vez de um MP4 VP9/Opus de compatibilidade incerta.
- O download e a renderização completaram sem erros JavaScript; o wake lock foi liberado.
- O WebM atual tem SHA-256 `471051870c5252b6812aaba48bf8692baf1a2ae9bb19ac38df2ea02d0fe72594`, 47.037.333 bytes e 119,999492 s.
- FFprobe confirmou VP9 720×1280 e Opus estéreo a 48 kHz. FFmpeg decodificou vídeo e áudio até o fim com log de erro vazio.
- Áudio medido: média −14,2 dB, pico −9,7 dB. O frame aos 2 s confirmou banner e a palavra sincronizada “LEGENDA”. As falas controladas terminam aos 4,25 s; portanto, a ausência de texto aos 60 s é esperada.

Relatórios e mídia de teste: `artifacts/mobile-validation/` (artefatos locais, ignorados pelo Git).

## Share target / retorno do YTDLnis — simulação real no service worker

- Um POST multipart com um arquivo WebM de 10.979.667 bytes foi interceptado pelo service worker.
- O arquivo foi salvo no cache local e o retorno `/?sharedVideo=1` ocorreu.
- O editor reimportou `retorno-ytdlnis.webm`, leu 121,008 s e removeu o cache temporário.
- Nenhum upload de mídia ao servidor foi necessário.
- Relatório: `artifacts/mobile-validation/pwa-share-report.json`.

## Limitações ainda não validadas

1. Nenhum telefone físico foi testado. Instalação PWA, menu Compartilhar do Android, YTDLnis instalado, economia de bateria/memória e gravação na Galeria precisam de teste no aparelho.
2. Nenhum download de mídia do YouTube foi obtido; o servidor continua sujeito a 403/`STREAM_INTERRUPTED`. Metadados, player ou thumbnail não contam como download.
3. A exportação MP4 H.264/AAC não foi validada de ponta a ponta neste ambiente. WebM foi validado; Safari/iOS e Chrome Android físico continuam pendentes.
4. A qualidade e a sincronia de um provedor real de reconhecimento de fala não foram validadas no teste de render controlado.
5. O push ao GitHub não está autorizado e não há token do Vercel CLI. Nenhum novo staging completo foi implantado; produção permanece intocada.
