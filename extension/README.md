# KaiwaTube Watch – Extension Phụ đề Song ngữ JA-VI (Phong cách Netflix)

Tiện ích mở rộng Chrome (Manifest V3) giúp học tiếng Nhật trực tiếp trên YouTube với phụ đề song ngữ Nhật–Việt, Furigana offline tức thì (`0ms`), tra từ & Kanji, và phân tích ngữ pháp bằng Gemini AI.

## Tính năng chính
- **Phụ đề song ngữ phong cách Netflix** phủ trực tiếp trên trình phát YouTube (hỗ trợ Default, Theater và Fullscreen).
- **Furigana offline (Kuromoji):** Tự gắn phiên âm Hiragana trên chữ Hán không cần mạng, tách từ chính xác về dạng từ điển (`baseForm`).
- **Tra từ & Kanji tức thì:** Bấm trực tiếp vào bất kỳ từ nào trên phụ đề để tạm dừng video, xem nghĩa tiếng Việt, Hán–Việt, bộ thủ và mẹo nhớ từ hệ sinh thái KaiwaTube.
- **Đa nguồn phụ đề:** Tự lấy YouTube CC bằng IP trình duyệt (tự dịch sang tiếng Việt nếu video chỉ có sub Nhật), đồng bộ kho Sub Cộng đồng từ KaiwaTube, hoặc nạp file `.SRT / .VTT`.
- **Phân tích AI Gemini:** Giải thích chi tiết ngữ pháp, chia thể động/tính từ, thành phần lược bỏ khẩu ngữ và **AI Gộp câu** (khi nhập Gemini API Key trong popup).

## Phím tắt luyện nghe trên YouTube
- `A`: Lùi 1 câu thoại
- `S`: Bật/tắt lặp lại câu hiện tại
- `D`: Tiến 1 câu thoại
- `Q`: Bật/tắt tự dừng cuối mỗi câu (Shadowing)
- `F`: Bật/tắt Furigana
- `V`: Bật/tắt nghĩa tiếng Việt

## Cài đặt & Build
```bash
cd extension
bun install
bun run build
```

1. Mở Chrome và truy cập `chrome://extensions/`
2. Bật **Developer mode (Chế độ dành cho nhà phát triển)**
3. Bấm **Load unpacked (Tải tiện ích đã giải nén)** và chọn thư mục `extension/dist`
