# Voz do John

A voz é gerada no próprio aparelho, sem internet e sem cota. Nada do que o John diz sai do iPhone por causa da voz.

- `natural/`, `natural.js`: voz natural Supertonic 2 (versão int8 do projeto sherpa-onnx). Código MIT; modelo com licença OpenRAIL-M, que proíbe usos abusivos, como se passar por alguém. `vozes.bin` tem as 5 vozes masculinas.
- `voz.js`: a voz leve, que fala enquanto a natural baixa e fica de reserva.
- `john.onnx`, `fonemas.json`: voz Piper `en_US-john-medium` (versão int8 do projeto sherpa-onnx). Gravações do LibriVox, em domínio público.
- `ort*`: onnxruntime-web 1.31.1 (MIT).
- `phonemizer.js`: phonemizer 1.2.1 (Apache-2.0), que inclui o eSpeak NG (GPL-3.0).

Ao trocar qualquer arquivo daqui, mude `ea-voz-1` em `voz.js`, `natural.js` e `sw.js`.
