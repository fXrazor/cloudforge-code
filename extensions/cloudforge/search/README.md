# The model behind search by meaning

`potion-base-8M.bin` holds one row of 256 numbers for each of 29,528 pieces of English words. `src/documents/meaning.ts` reads it. It works on the computer itself: nothing is sent anywhere, and nothing is downloaded.

- Model: [potion-base-8M](https://huggingface.co/minishlab/potion-base-8M) by Minish Lab, revision `bf8b056651a2c21b8d2565580b8569da283cab23`, MIT. It was distilled from BAAI/bge-base-en-v1.5, also MIT. The licence is in `LICENSE`.
- The weights it was made from (`model.safetensors`): SHA-256 `f65d0f325faadc1e121c319e2faa41170d3fa07d8c89abd48ca5358d9a223de2`.
- `potion-base-8M.bin`: SHA-256 `0f5f53ec296c04e0ef61c983cc3690dcb0ed3a81def446ce89f3e0fb469bd881`, 4.1 MB. The weights take 30 MB; four bits a number keep the order of the results nearly the same.

To make it again, put `model.safetensors` and `tokenizer.json` of the model in a folder and run:

```sh
python3 pack.py <folder> potion-base-8M.bin
```

This folder is not `media/`, which is build output and is not in Git.
