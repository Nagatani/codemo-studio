export const DEFAULT_MARKDOWN = `---
title: "Python入門：変数の基本を1分で理解しよう"
default_speaker: "VOICEVOX Nemo:男声2"
default_speed: 1.1
bgm: "lofi_study.mp3"
bgm_volume: 0.15
show_ending_credit: true
---

[LAYOUT: title]
# 1. 変数とは？

[SE: chime]
こんにちは！今回はPythonの**変数**について、1分で分かりやすく解説します。
[WAIT: 0.5]
変数とは、一言でいうと**データを入れておくための箱**のことです。

---

[LAYOUT: code-split]
# 2. 変数の書き方

\`\`\`python {1} title="main.py"
name = "太郎"
age = 20
print(name)
\`\`\`

[POINT: 変数名 = 値 の形で書く]
Pythonで変数を作るのはとても簡単です。
1行目を見てください。\`name\` という箱に、\`"太郎"\` という文字を入れています。
[WAIT: 0.3]

---

[LAYOUT: code-split]

\`\`\`python {1-2} title="main.py"
name = "太郎"
age = 20
print(name)
\`\`\`

[SPEAKER: VOICEVOX Nemo:女声1]
ここで大事なポイントです。
文字を入れるときは**ダブルクォーテーション**で囲みますが、2行目の \`20\` のような数字はそのまま書きます。

---

[LAYOUT: code-console]
# 3. 実行してみよう

\`\`\`python {3} title="main.py"
name = "太郎"
age = 20
print(name)
\`\`\`

\`\`\`console title="$ python main.py"
太郎
\`\`\`

[SE: pop]
最後に3行目の \`print(name)\` を実行すると、箱の中身である**太郎**が画面に表示されます。
[WAIT: 0.5]
これで変数の基本はバッチリです！次の動画では、変数を使った計算に挑戦しましょう。
`;
