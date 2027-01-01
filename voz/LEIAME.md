# Voz do John

A voz é gerada no próprio aparelho, sem internet e sem cota. Nada do que o John diz sai do iPhone por causa da voz.

- `john.onnx`, `fonemas.json`: voz Piper `en_US-john-medium` (versão int8 do projeto sherpa-onnx). Gravações do LibriVox, em domínio público.
- `ort*`: onnxruntime-web 1.31.1 (MIT).
- `phonemizer.js`: phonemizer 1.2.1 (Apache-2.0), que inclui o eSpeak NG (GPL-3.0).
- `voz.js`: o trabalhador que junta as partes.

Ao trocar qualquer arquivo daqui, mude `ea-voz-1` em `voz.js` e em `sw.js`.
