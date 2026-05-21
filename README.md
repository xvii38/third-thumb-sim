# Sixth-Finger Reproduction (Third Thumb, software simulation)

論文 "Robotic hand augmentation drives changes in neural body representation"
(Kieliba et al., Science Robotics 2021) で用いられる **Third Thumb（6本目の指）の身体拡張デバイス**
のうち、追体験可能なアルゴリズム的コア —
「**他の身体部位による supernumerary digit の随意制御** + **物体把持**」 —
をブラウザ上でソフトウェアシミュレーションとして再現したものです。

## 必要環境
- Chrome / Edge / Safari (最近のもの)
- ウェブカメラ
- ローカル HTTPS or `localhost` での起動 (`file://` 直接開きはカメラ拒否される)

## 起動方法

```powershell
# このディレクトリで簡易HTTPサーバを起動
python -m http.server 8000
# あるいは Node があれば
npx serve .
```

ブラウザで `http://localhost:8000/` を開く → **Start** を押す → カメラ権限を許可。

## 使い方
1. **左手**を手のひらをカメラに向けて出す → 親指側（橈側）にマゼンタの **6本目の指** が現れる
2. **右手の人差し指**を曲げ伸ばし → 6本目の指の屈伸として転写される（他身体部位による随意制御）
3. 6本目の指先と左手の親指の腹で **画面の物体をつまんで移動** できる
4. つまみを開くと物体は離れる

## 動画撮影の手順（提出物用）
1. OBS / Windows ゲームバー (Win+G) / QuickTime いずれかで画面録画開始
2. 5本指では難しい/不可能な操作（例：大球を左手だけで保持 → 6本目で別の物体をつまむ）をデモ
3. 30秒〜60秒程度推奨

## 構成ファイル
- `index.html` — UI とライブラリ読み込み
- `main.js` — MediaPipe Hands で両手検出 → 6本目の指のFK → 把持判定
- `style.css` — レイアウト
- `REPORT.md` — 提出レポート本文（→ PDF出力）
