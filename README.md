# MiniYT

Mini player YouTube untuk Windows: window kecil frameless yang selalu di atas (always-on-top), dibuat dengan Tauri v2. Paste link YouTube, videonya langsung diputar — cocok ditaruh di pojok layar sambil kerja.

## Fitur

- Always-on-top (bisa dimatikan lewat tombol pin) dan window frameless dengan sudut membulat
- Auto-deteksi link YouTube dari clipboard saat app dibuka/difokuskan, plus tombol switch untuk langsung pindah ke video di clipboard
- Ghost mode: window jadi ~43% transparan saat kursor di luar
- Riwayat 5 video terakhir dengan thumbnail
- Rasio window terkunci 16:9 saat resize
- Snap ke pojok layar, global hotkey show/hide, kontrol keyboard
- Close menyembunyikan ke system tray; keluar lewat menu tray

## Shortcut

| Tombol | Fungsi |
| --- | --- |
| `Ctrl+V` | Putar link dari clipboard (di mana saja dalam window) |
| `Space` | Play/pause |
| `←` / `→` | Mundur/maju 5 detik |
| `↑` / `↓` | Volume ±10% |
| `Esc` | Kembali ke layar awal |
| `Ctrl+1`–`Ctrl+4` | Snap ke pojok layar (kiri-atas, kanan-atas, kiri-bawah, kanan-bawah) |
| `Ctrl+Shift+Y` | Tampil/sembunyikan window (global, dari aplikasi mana pun) |

## Instal

Unduh installer dari halaman [Releases](../../releases), atau build sendiri:

```
npm install
npm run build
```

Hasilnya di `src-tauri/target/release/mini-yt.exe` dan installer NSIS di `src-tauri/target/release/bundle/nsis/`.

Untuk development: `npm run dev`.
