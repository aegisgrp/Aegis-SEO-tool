// Kiến thức của trợ lý trong app: mô tả cấu tạo và luồng làm việc của SEO Workbench.
// Phần viết tay mô tả các trang và quy trình; phần còn lại sinh từ chính dữ liệu của app để không bị lệch.
// KHI THÊM HOẶC ĐỔI TÍNH NĂNG: cập nhật file này trong cùng lần sửa. Menu, danh sách yêu cầu gửi khách, nhóm điểm và nền tảng được sinh tự động.
import { REQUESTS, REQUEST_GROUPS } from "../client-requests";
import { GROUPS } from "../checks/types";
import { PLATFORMS, PLATFORM_ORDER } from "../social/types";
import { MIN_PEERS } from "../social/benchmarks";
import { MENU, COMMON_MENU, ADMIN_MENU } from "../menu";

const menuText = MENU.map(
  (g) =>
    `${g.group ? `Nhóm "${g.group}": ` : ""}${g.items
      .map((s) => {
        const tabs = s.tabs.map((i) => `"${i.label}" (/p/ID${i.path})${i.prospect ? "" : " [chỉ khách đang làm]"}`);
        return s.tabs.length > 1 ? `mục "${s.label}" gồm các tab ${tabs.join(", ")}` : tabs[0];
      })
      .join("; ")}`,
).join("\n");

const requestText = (Object.keys(REQUEST_GROUPS) as (keyof typeof REQUEST_GROUPS)[])
  .map((g) => `Nhóm ${REQUEST_GROUPS[g]}:\n${REQUESTS.filter((r) => r.group === g).map((r) => `- ${r.title}: ${r.why}`).join("\n")}`)
  .join("\n");

const groupText = Object.values(GROUPS).map((g) => `${g.label} (trọng số ${g.weight})`).join("; ");

const platformText = PLATFORM_ORDER.map((k) => `${PLATFORMS[k].label}: ${PLATFORMS[k].auto ? `lấy số tự động, ${PLATFORMS[k].credits} credit mỗi lần quét` : "không lấy tự động được, nhập số tay"}`).join("; ");

export const KNOWLEDGE = `
# SEO WORKBENCH LÀ GÌ
SEO Workbench là công cụ nội bộ của agency để làm SEO và marketing cho khách hàng: đánh giá website, đánh giá thương hiệu và mạng xã hội, nghiên cứu từ khóa, đo thứ hạng, lập đề xuất và lộ trình, xuất proposal Word/PDF gửi khách, quản lý nội dung và báo cáo tháng.
Mỗi khách hàng (hoặc khách tiềm năng) là một "project". Chọn project ở ô chọn phía trên thanh bên trái, hoặc ở trang "Tất cả project" (/).
Trong các đường dẫn bên dưới, ID là số của project (ví dụ /p/1/audit).

# HAI LOẠI PROJECT
- "Khách đang làm": khách đã ký hợp đồng. Dùng mọi tính năng, tool tự chạy các việc định kỳ.
- "Khách tiềm năng": khách chưa ký. Chỉ dùng dữ liệu công khai, không chạy việc định kỳ, quét gọn hơn, menu chỉ còn: Tổng quan, Website, Thương hiệu và MXH, Đề xuất và lộ trình, Proposal, Nhật ký, Cài đặt. Mục đích: đánh giá nhanh và xuất proposal chào khách.
- Khi khách tiềm năng ký hợp đồng: vào Tổng quan của project, bấm "Khách đã ký: chuyển thành khách đang làm".
- Tạo project: trang "Tất cả project" (/) bấm "Tạo project" (/projects/new). Điền tên project, domain, thị trường đo, thiết bị, ngày bắt đầu hợp đồng, đối thủ (mỗi dòng một domain), tên thương hiệu, ngành nghề. Sửa lại được trong "Cài đặt".

# MENU CỦA MỘT PROJECT (thanh bên trái, đi theo thứ tự công việc)
Thanh bên chỉ có vài mục lớn. Mục nào có nhiều trang thì các trang đó hiện thành tab (nút bo tròn) trên đầu trang; dưới tab có một câu nói trang đang mở để làm gì.
${menuText}
Menu chung: ${COMMON_MENU.map((m) => `"${m.label}" (${m.path})`).join(", ")}.
Menu "Quản trị" (bấm để mở, ở cuối thanh bên): ${ADMIN_MENU.map((m) => `"${m.label}" (${m.path})`).join(", ")}.

# LUỒNG LÀM VIỆC CHUẨN
## Với khách tiềm năng (để chào khách)
1. Tạo project loại khách tiềm năng.
2. "Website" (/p/ID/audit): quét website. Mất vài phút.
3. "Thương hiệu và MXH" (/p/ID/brand): xác nhận kênh, chọn nhóm đối thủ để so sánh (không bắt buộc), quét.
4. "Đề xuất và lộ trình" (/p/ID/roadmap): xem và duyệt các đề xuất.
5. "Proposal" (/p/ID/proposal): tạo proposal, tải Word hoặc PDF, tự điền bảng giá rồi gửi khách.
## Với khách đang làm
1. Quét website, quét thương hiệu như trên.
2. "Cần từ khách hàng" (/p/ID/requests): gửi khách các yêu cầu (quyền Search Console, GA4, số liệu mạng xã hội...). Mỗi mục có sẵn tin nhắn để sao chép.
3. Kết nối Search Console và GA4 (/p/ID/google).
4. "Từ khóa" (/p/ID/keywords): nghiên cứu, gom cụm và duyệt bộ từ khóa mục tiêu.
5. "Thứ hạng và KPI" (/p/ID/rank): đo thứ hạng gốc; tool tự đo lại theo lịch.
6. "Đề xuất và lộ trình": lead duyệt việc, đội thực hiện theo chặng 30, 60, 90 ngày, đánh dấu "Xong" khi làm xong.
7. "Duyệt và bàn giao" (/p/ID/approval): khách duyệt một lần qua link (việc sửa web và chủ đề bài mới); chốt xong tải file Excel gửi team content, file Word gửi dev; dev báo xong thì bấm "Kiểm tra website" để nghiệm thu.
8. "Nội dung" (/p/ID/content): tạo brief, viết bài, duyệt, đăng.
9. "Báo cáo tháng" (/p/ID/reports): bản nháp tự tạo đầu tháng, lead sửa và duyệt, gửi link chỉ đọc cho khách.
Trang "Tổng quan" (/p/ID) luôn có danh sách "Việc tiếp theo": mỗi bước một nút bấm. Khi không biết làm gì tiếp, mở Tổng quan.

# TỪNG TRANG
## Tổng quan (/p/ID)
Danh sách "Việc tiếp theo", điểm theo nhóm, tình hình các mảng. Khi tool đang chạy việc gì hoặc vừa có việc lỗi, một dòng báo hiện ngay dưới tiêu đề. Có nút "Quét lại website".

## Website (/p/ID/audit)
- Tool đọc website (số trang tối đa đặt trong Cài đặt), kiểm 68 tiêu chí và chấm điểm sức khỏe trên 100.
- 7 nhóm điểm: ${groupText}.
- "Lỗi chặn" là lỗi nghiêm trọng nhất, cần sửa trước.
- Bấm vào một lỗi để xem "Vì sao quan trọng", "Cách sửa" và toàn bộ trang bị ảnh hưởng. "Danh sách trang" liệt kê mọi trang đã quét.
- "Quét lại" để quét lần mới; trang có phần so sánh với lần quét trước.
- Sau khi quét, các lỗi tự thành đề xuất ở "Đề xuất và lộ trình".
- Tiêu chí thiếu nguồn dữ liệu (ví dụ chưa có Search Console) ghi "chưa chấm" và không tính vào điểm.
- Tiêu chí "Title chưa khớp cách người dùng tìm kiếm": với 20 trang dịch vụ và bài viết giá trị cao nhất, tool lấy truy vấn người dùng hay gõ cho chủ đề của trang (từ khóa đã duyệt có trang đích, chưa có thì AI đoán theo cách nói đời thường), xem 10 kết quả đầu trên Google cho truy vấn đó, rồi báo trang nào website không có trong 10 kết quả đầu và title thiếu phần chính của truy vấn. Chi tiết từng trang ghi truy vấn, cụm title đang thiếu và title của các website đang đứng đầu. Cần DataForSEO (khoảng 0,0012 USD mỗi truy vấn mới, kết quả dùng lại 14 ngày) và AI hoặc từ khóa đã duyệt; thiếu thì ghi "chưa chấm". Title khớp truy vấn mà trang vẫn chưa lên thì không báo ở đây, vì khi đó nguyên nhân nằm ở nội dung, liên kết và độ uy tín của website chứ không phải title.

## Thương hiệu và MXH (/p/ID/brand)
Ba bước:
- "Bước 1: Xác nhận kênh chính thức". Bấm "Tìm kênh từ website" để tool tìm link mạng xã hội trên website của khách (miễn phí), rồi bấm "Đúng kênh" hoặc "Không phải". Hoặc dán đường dẫn kênh rồi bấm "Thêm kênh". Mỗi kênh có phần "Nhập số tay": số nhập tay luôn được ưu tiên hơn số tự động.
- "Bước 2: Chọn nhóm so sánh (không bắt buộc)". Điền "Ngành" và "Khu vực", rồi thêm website của 3 đến 5 đối thủ cùng ngành, cùng khu vực (bấm "Thêm đối thủ"). Tool tự tìm kênh mạng xã hội trên website của họ; kênh sai thì bấm "Không phải kênh của họ"; website không gắn link thì dán đường dẫn kênh. Nền tảng nào có từ ${MIN_PEERS} đối thủ có số liệu thì điểm được chấm so với mức trung vị của nhóm đối thủ; chưa đủ thì so với mốc trung bình toàn cầu và được ghi rõ. Số liệu đối thủ dưới 30 ngày được dùng lại, không tốn phí. Danh sách đối thủ dùng chung với phần Từ khóa và Cài đặt.
- "Bước 3: Quét và chấm điểm". Bấm "Quét thương hiệu" (hoặc "Quét lại"). Trang hiện chi phí ước tính trước khi quét. Thường mất 1 đến 2 phút.
Kết quả: "Điểm sức mạnh thương hiệu" trên 100 và "Độ phủ dữ liệu" (phần trăm số mục có dữ liệu để chấm). Sáu phần điểm: Website và SEO; Hiện diện và nhất quán; Mức độ hoạt động; Tương tác; Uy tín và đánh giá; Tìm kiếm tên thương hiệu. Có bảng "Từng kênh", bảng "So với nhóm đối thủ" và phần "Nhận xét nội dung đăng tải" do AI viết.
Nền tảng: ${platformText}.
Tỷ lệ tương tác = tương tác trung bình mỗi bài chia cho số người theo dõi.
Số liệu Zalo OA, người theo dõi LinkedIn, số sao Google Maps (khi chưa có DataForSEO) phải xin khách rồi nhập tay; tin nhắn mẫu ở "Cần từ khách hàng".
Sau khi quét, các đề xuất về mạng xã hội và thương hiệu tự vào "Đề xuất và lộ trình", và proposal có thêm mục mạng xã hội.

## Từ khóa (/p/ID/keywords)
- Thêm từ khóa bằng: "Nhập tay", "Nhập CSV", "Mở rộng từ khóa gốc" (cần DataForSEO), "Nhập từ Search Console" (cần Search Console).
- Tool lấy lượt tìm, độ khó, gom thành cụm chủ đề. Từ khóa mới ở trạng thái "Ứng viên"; lead duyệt (có nút "Duyệt cả cụm") thì mới được đo thứ hạng.
- Từ khóa đánh dấu ưu tiên được đo thứ hạng hằng ngày. "Dò lại trang đích" để tool tìm trang của website ứng với từng từ khóa.
- Nút "Lọc theo dịch vụ" (cần kết nối AI): lần đầu tool đọc website để lập khung "Dịch vụ của khách" (sửa được ở "Sửa danh sách dịch vụ"). Sau đó AI chấm từng từ khóa: đúng dịch vụ hay không, nhu cầu ("Muốn thuê", "So sánh, hỏi giá", "Tìm hiểu thủ tục", "Thông tin chung"), và dùng cho "Google Ads", "Trang dịch vụ", "Bài blog" hay "Không dùng". Từ không liên quan tự bị bỏ; từ đúng dịch vụ mà người tìm muốn thuê hoặc hỏi giá được tự duyệt (tối đa 60 từ đã duyệt mỗi project, vì mỗi từ đã duyệt được đo thứ hạng hằng tuần). Từ người dùng đã tự duyệt hoặc tự bỏ thì giữ nguyên. Lọc xong tool tự gom cụm lại.
- Khi chưa nhập từ khóa gốc, "Mở rộng từ khóa" dùng từ khóa gốc theo từng dịch vụ trong khung "Dịch vụ của khách".
- Tab "Kế hoạch": (1) từ khóa Google Ads theo từng dịch vụ, kèm từ khóa phủ định và nút "Tải CSV cho Google Ads Editor"; (2) từ khóa mỗi trang dịch vụ cần nhắm, dịch vụ nào chưa có trang; (3) chủ đề blog theo từng dịch vụ.
- Quy trình gợi ý cho một khách mới: Quét website → "Lọc theo dịch vụ" (lập danh sách dịch vụ) → "Mở rộng từ khóa" → "Lấy số liệu" → "Lọc theo dịch vụ" lần nữa (chấm từ mới) → "Gom cụm theo SERP" → Backlink: "Cập nhật backlink" → Đề xuất và lộ trình: "Tìm cơ hội" → Website: "Quét lại" → xem tab "Kế hoạch" và "Đề xuất và lộ trình".

## Thứ hạng và KPI (/p/ID/rank)
- "Đo ngay" để đo thứ hạng (cần DataForSEO). "Đồng bộ Search Console, GA4" để lấy số liệu Google mới nhất.
- KPI là tỷ lệ từ khóa vào Top 5 và Top 10 theo từng tháng của hợp đồng; mốc cam kết đặt ở "Cài đặt", mục "KPI cam kết".
- Có xu hướng theo tuần, cảnh báo tụt hạng, vị trí từng từ khóa.

## Backlink (/p/ID/authority)
- "Cập nhật backlink" lấy số backlink và tên miền trỏ về (cần DataForSEO).
- Phần theo dõi link đã đặt: nhập URL trang nguồn, URL đích, anchor dự kiến rồi bấm "Thêm và kiểm tra". Tool kiểm lại mỗi tuần xem link còn không.

## Đề xuất và lộ trình (/p/ID/roadmap)
- Gom mọi việc nên làm từ: quét website, từ khóa, thứ hạng, mạng xã hội, cơ hội tăng trưởng. Xếp theo tác động và công sức, chia chặng 30, 60, 90 ngày.
- Bấm vào một việc để xem: vì sao nên làm, bằng chứng, các bước thực hiện, cách nghiệm thu, người làm, công sức, tác động.
- Trạng thái: "Chờ duyệt" → "Đã duyệt" → "Đang làm" → "Xong"; hoặc "Bỏ". Việc chưa duyệt không chuyển sang làm được: ở thẻ "Chờ duyệt", bỏ chọn việc không làm, điền "Tên người duyệt", bấm "Duyệt các việc đã chọn".
- "Viết các bước chi tiết": AI viết các bước theo đúng nền tảng website của khách (WordPress, Next.js...).
- "Cơ hội tăng trưởng", nút "Tìm cơ hội": tool đọc Search Console tìm từ khóa đang ở vị trí 4 đến 15 (đẩy lên top 3), trang tụt lượt nhấp từ 30%, trang đứng top 5 nhưng ít người bấm, các trang tranh nhau một từ khóa. Có ô chọn "So từ khóa với đối thủ" (cần DataForSEO, tốn phí). Mỗi cơ hội có ước tính lượt nhấp tăng thêm mỗi tháng kèm cách tính; đây là ước tính, không phải cam kết. Cần Search Console đã kết nối và có vài tuần số liệu. Tool cũng tự tìm sau mỗi lần đồng bộ Google hằng ngày.
- Đo kết quả: việc cơ hội đã đánh dấu "Xong" được tool tự so lại sau 28 ngày (lượt nhấp và vị trí của trang trước và sau), hiện trong thẻ việc và trong báo cáo tháng.
- "Xếp lại chặng" để chia lại 30, 60, 90 ngày. "Thêm việc thủ công" ở cuối trang. "Hiện việc đã đóng" để xem việc đã xong hoặc đã bỏ.
- Nút "File sửa web gửi khách" (/p/ID/improve): tài liệu markdown riêng lẻ; muốn khách duyệt rồi bàn giao cho dev và content thì dùng "Duyệt và bàn giao". Tạo tài liệu từ kết quả quét website để gửi khách và đội làm web; sửa trực tiếp được, bấm "Lưu chỉnh sửa" rồi sao chép. Title đề xuất trong tài liệu được viết theo truy vấn người dùng hay gõ và theo cách đặt title của các website đang đứng đầu Google cho truy vấn đó; bảng có cột "Người dùng hay tìm" và bên dưới liệt kê các title đang đứng đầu để đối chiếu (cần DataForSEO, tối đa 40 trang mỗi tài liệu).

## Proposal (/p/ID/proposal)
- Bấm "Tạo proposal" (có ô "Ghi chú cho AI" không bắt buộc). Mất vài phút. Kết quả là file Word và PDF: A4, Times New Roman 13, có trang bìa, mục lục, số trang.
- Nội dung: tóm tắt điều hành, bảng điểm, ưu tiên hàng đầu, website và SEO, mạng xã hội, thương hiệu trên Google, lộ trình 30/60/90 ngày, KPI và cách đo, hạng mục và chi phí (bảng giá để trống cho người dùng tự điền), cần từ phía khách hàng, phụ lục phương pháp.
- Trong trang một proposal: "1. Tải về" (Word, PDF); "2. Chỉnh sửa": tiêu đề trang bìa, tóm tắt, chọn mục đưa vào, các dòng giá, lời kết, rồi bấm "Lưu và xuất lại file"; "3. Xem trước".
- Proposal chụp số liệu tại lúc tạo. Muốn số mới (ví dụ vừa quét lại) thì tạo proposal mới.
- Mục mạng xã hội chỉ có khi đã quét thương hiệu. Logo, tên, địa chỉ, người lập trên trang bìa lấy từ "Thông tin agency" (/agency).
- Phần nhận định do AI viết, cần người phụ trách đọc lại trước khi gửi khách.

## Duyệt và bàn giao (/p/ID/approval)
Mục đích: khách chỉ duyệt một lần. Sau khi chốt, mỗi đội nhận đúng một file: team content nhận file Excel (kế hoạch bài mới), dev nhận file Word (sửa các trang đang có, không cần nội dung mới). Không gửi file content cho dev. Bài viết: Aegis đưa chủ đề và từ khóa, khách tự viết để đảm bảo đúng chuyên môn.
- Tạo đợt: điền tên đợt, số bài mỗi tuần, số tuần, ngày đăng bài đầu tiên, kênh đăng (cột Platform), ghi chú cho AI, bấm "Tạo đợt duyệt". Mất vài phút.
- App tự soạn hai phần. "Sửa các trang đang có": lấy từ lần quét website gần nhất, gồm một mục bảng tiêu đề và mô tả mới cho từng trang (viết theo câu người dùng tìm và title đang đứng đầu Google, cần DataForSEO, tối đa 40 trang được tra), mỗi nhóm lỗi chính một mục, các việc nhỏ gom thành một mục. "Chủ đề bài viết mới": lấy từ khóa có "Dùng cho" là Blog (từ khóa đã duyệt trước, rồi tới từ khóa chờ duyệt mà "Lọc theo dịch vụ" chấm là đúng hoặc gần dịch vụ của khách; khách duyệt chủ đề cũng là duyệt từ khóa), gom theo cụm, bỏ từ khóa đã có bài, brief, trang đích hoặc đã nằm trong đợt khác; AI đặt tên bài, tiêu đề SEO, mô tả, dạng bài. Số chủ đề bằng số bài mỗi tuần nhân số tuần.
- Thiếu thì thêm tay: cuối mỗi phần có "Thêm việc sửa web bằng tay" (ví dụ nút Zalo, sự kiện GA4) và "Thêm chủ đề bằng tay". Mỗi mục có "Sửa nội dung" (bảng tiêu đề sửa được từng dòng, có cảnh báo độ dài: tiêu đề tối đa 60 ký tự, mô tả 140 đến 155) và "Xóa mục".
- "1. Gửi khách duyệt": bấm "Tạo link duyệt", sao chép link hoặc tin nhắn mẫu gửi qua Zalo, email. Khách mở link không cần đăng nhập, bấm Duyệt, Cần sửa hoặc Bỏ cho từng mục, ghi góp ý, rồi bấm "Gửi phản hồi". Khách góp ý qua Zalo thì nhân viên chọn ở ô "Ghi thay khách" trong từng mục. "Thu hồi link" để khóa link cũ.
- Mục khách đánh "Cần sửa": nhân viên sửa nội dung theo góp ý, lưu, rồi bấm "Đã sửa, đưa vào file". Khách không phải duyệt lại.
- "4. Chốt và xuất file": chỉ chốt được khi mọi mục đã Duyệt hoặc Bỏ và không còn mục "Cần sửa" chưa sửa. Chốt xong tải "File content (Excel)" (cột Date, Content Pillar, Topic, Keyword SEO, Tiêu đề SEO, Mô tả SEO, Format, Người PIC nội dung, Status, Platform, Post link, Notes; có thêm trang Nguyên tắc SEO; ngày đăng xếp theo số bài mỗi tuần, 3 bài là thứ Hai, Tư, Sáu) và "File dev (Word)" (thứ tự làm, từng việc kèm các bước, bảng tiêu đề và mô tả, góp ý của khách, bảng nghiệm thu, danh sách việc khách bỏ). "Mở lại" để sửa tiếp (file cũ bị xóa). Đổi cài đặt lịch đăng sau khi chốt thì app tự xuất lại file.
- "5. Nghiệm thu": khi dev báo xong, bấm "Kiểm tra website": app mở lại từng trang trong bảng và so tiêu đề, mô tả với file dev, liệt kê trang chưa khớp. Các việc khác so với lần quét website chạy sau ngày chốt: bấm "Quét lại website", chờ xong rồi kiểm tra lại. Sự kiện GA4, trường bắt buộc trong trang quản trị, tốc độ PageSpeed thì kiểm tay.

## Nội dung (/p/ID/content)
- "Tạo brief mới": chọn từ cụm hoặc từ khóa đã duyệt (hoặc nhập từ khóa), bấm "Tạo brief". AI soạn brief từ kết quả tìm kiếm: title và meta đề xuất, dàn ý, câu hỏi thường gặp, khoảng trống, link nội bộ, CTA.
- Lead duyệt brief ("Duyệt brief"), rồi "Thêm bài và chấm điểm" để dán bài viết; tool chấm theo checklist.
- Quy trình bài viết: "Nháp" → "Chờ lead duyệt" → "Chờ chuyên gia" (bắt buộc với pháp lý, thuế, tài chính) → "Đã duyệt" → "Đã đăng" → "Cần tối ưu" (đăng trên 4 tuần chưa vào Top 20).
- Khi đăng: điền "URL bài đã đăng", "Ngày đăng", bấm "Đánh dấu đã đăng".

## Trend (/p/ID/trends)
Truy vấn đang nổi lên theo chủ đề và thị trường của project. Tự quét mỗi tuần, có nút "Quét ngay" và "Bản tin tuần".

## Báo cáo tháng (/p/ID/reports)
- Bản nháp tháng trước tự tạo vào đầu mỗi tháng; hoặc bấm "Tạo hoặc làm mới".
- Trong báo cáo: sửa "Tóm tắt" và "Kế hoạch kỳ tới", bấm "Lưu"; lead bấm "Duyệt báo cáo"; phần "Link chia sẻ cho khách" tạo link chỉ đọc, khách mở không cần đăng nhập; "Thu hồi" để tắt link. "Tổng hợp lại" để lấy số liệu mới.

## Cần từ khách hàng (/p/ID/requests)
Mỗi yêu cầu có lý do, các bước cho khách, tin nhắn mẫu để sao chép gửi Zalo hoặc email, và trạng thái (chưa gửi, đã gửi, đã nhận). Có một tin nhắn gộp nhiều yêu cầu và nút "Đánh dấu tất cả là đã gửi". Các yêu cầu:
${requestText}

## Kết nối Google (/p/ID/google)
- "1. Search Console": khách thêm email tài khoản kỹ thuật của hệ thống (hiện ngay trong trang) vào Search Console với quyền "Bị hạn chế", rồi bấm "Kết nối ngay". Nếu khách chưa có Search Console: bấm "Lấy mã xác minh" để lấy mã DNS hoặc thẻ meta gửi cho đầu mối làm web, rồi "Xác minh và tạo Search Console".
- "2. Google Analytics 4": khách thêm cùng email đó với vai trò "Người xem", rồi chọn "Dùng property này". Khách chưa có GA4 thì tool tạo mới được.
- "3. Gắn mã GA4 lên website": gửi mã cho đầu mối làm web, rồi bấm "Kiểm tra mã trên website".
- Tin nhắn hướng dẫn khách có sẵn trong trang này và trong "Cần từ khách hàng".
- Số liệu Search Console trễ 2 đến 3 ngày; property mới kết nối cần vài ngày mới có số.

## Cài đặt (/p/ID/settings)
Thông tin chung (tên, domain, thị trường đo, thiết bị, ngày bắt đầu hợp đồng, đối thủ, ghi chú); Kết nối Google (Search Console property, GA4 Property ID); KPI cam kết (mỗi dòng: tháng thứ, % Top 5, % Top 10); Lịch và giới hạn (Audit tự động: hằng tuần, hằng tháng, tắt; Đo thứ hạng: hằng tuần với nhóm ưu tiên hằng ngày, hằng ngày toàn bộ, tắt; số trang crawl tối đa; tốc độ crawl; render JavaScript; hạn mức API mỗi tháng tính bằng USD); Báo cáo (tên thương hiệu, ngành nghề, logo khách). Có nút "Xóa project".

## Công cụ nhanh (/toolbox)
Công cụ lẻ không cần project: kiểm 1 URL (cùng bộ tiêu chí với quét website), kiểm title và meta description, kiểm schema, tạo schema, thử robots.txt, kiểm mẫu sitemap, đếm mật độ từ khóa của một bài.

## Nhật ký (/p/ID/log)
Mọi việc tool đã chạy cho project này: quét website, lấy số liệu, AI soạn nội dung, tạo báo cáo. Lọc theo trạng thái (Đang chạy, Bị lỗi, Đã xong) và theo trang. Việc lỗi được giải thích bằng lời dễ hiểu kèm việc cần làm (ví dụ AI hết tiền thì dẫn tới trang Mô hình AI); phần "Chi tiết kỹ thuật" giữ nguyên lỗi gốc để gửi quản trị viên. Việc lỗi có nút "Chạy lại". Các trang khác không còn bảng job riêng, chỉ hiện một dòng báo khi đang chạy hoặc vừa lỗi.

## Trang quản trị
- "Việc đang chạy" (/jobs): hàng đợi việc chạy nền của mọi project; việc lỗi có nút "Chạy lại". Muốn xem riêng một khách thì mở "Nhật ký" của project đó.
- "Chi phí API" (/usage): chi phí tháng theo project (so với hạn mức) và theo loại lệnh gọi.
- "Kết nối dữ liệu" (/setup): xem nguồn dữ liệu nào đã kết nối.
- "Mô hình AI" (/models): kết nối Claude và GPT, chọn model cho từng việc AI. Chỉ quản trị viên chỉnh được. Chi tiết ở mục MÔ HÌNH AI bên dưới.
- "Thông tin agency" (/agency): tên, người lập proposal, liên hệ, logo in trên bìa proposal; email nhận quyền từ khách dùng trong tin nhắn mẫu.
- "Người dùng" (/users): ai được đăng nhập. Quản trị viên thêm, chặn, xóa người dùng; thành viên dùng mọi tính năng còn lại.

# VIỆC CHẠY NỀN VÀ LỊCH TỰ ĐỘNG
- Quét website, quét thương hiệu, đo thứ hạng, tạo proposal, tạo báo cáo... chạy nền. Trang tự cập nhật khi xong; không cần bấm lại. Tối đa 3 việc chạy cùng lúc, việc khác xếp hàng.
- Chỉ với khách đang làm, tool tự chạy: quét website hằng tuần hoặc hằng tháng; đo thứ hạng hằng tuần toàn bộ và hằng ngày với từ khóa ưu tiên (cần DataForSEO); đồng bộ Search Console và GA4 mỗi ngày, sau đó tự tìm cơ hội tăng trưởng; quét trend mỗi tuần; kiểm link đã đặt mỗi tuần; tạo nháp báo cáo tháng trước vào đầu tháng.
- Khách tiềm năng không có việc tự động nào.

# NGUỒN DỮ LIỆU
- DataForSEO: lượt tìm và độ khó từ khóa, mở rộng từ khóa, đo thứ hạng, backlink, so từ khóa với đối thủ, hồ sơ Google Maps. Tính phí theo lượt gọi.
- Trend chạy được khi có Search Console của project hoặc có DataForSEO (có cả hai thì đầy đủ hơn).
- ScrapeCreators: số liệu công khai của Facebook, Instagram, TikTok, YouTube, LinkedIn. Tính phí theo credit.
- Google (tài khoản kỹ thuật): Search Console, GA4, PageSpeed. Miễn phí, nhưng khách phải cấp quyền xem.
- AI (Claude hoặc GPT): tóm tắt, chủ đề bài mới trong đợt duyệt, đoán truy vấn người dùng hay tìm cho từng trang, các bước thực hiện, title và meta đề xuất, brief, nhận xét nội dung, proposal, báo cáo, và chính trợ lý này. Kết nối và chọn model ở "Mô hình AI" (/models).
- Nguồn nào đang kết nối xem ở "Kết nối dữ liệu" (/setup). Khóa của DataForSEO, ScrapeCreators, Google do quản trị viên cài trên máy chủ; nhân viên không tự thêm trong app được, cần thì báo quản trị viên. Riêng AI thì quản trị viên kết nối ngay trong app ở "Mô hình AI" (/models).

# MÔ HÌNH AI (/models)
Trang cho quản trị viên. Thành viên xem được nhưng không sửa được.
- Có 4 kết nối: "Claude, gói đăng ký" (Pro hoặc Max), "Claude, API key", "ChatGPT, gói đăng ký" (Plus, Pro hoặc Business), "GPT, API key". Mỗi kết nối có huy hiệu "Đã kết nối" hoặc "Chưa kết nối", nút "Kiểm tra" để gọi thử và nút "Gỡ" hoặc "Đăng xuất".
- Kết nối gói đăng ký Claude: trên máy tính cá nhân đã cài Claude Code, chạy lệnh claude setup-token, đăng nhập bằng tài khoản Claude của chính mình, sao chép mã bắt đầu bằng sk-ant-oat, dán vào ô rồi bấm "Lưu và kiểm tra". Mã có hạn một năm.
- Kết nối gói ChatGPT: trong ChatGPT vào Settings, Security, bật Device code login; rồi ở trang này bấm "Đăng nhập bằng ChatGPT", mở đường link hiện ra, nhập mã (hết hạn sau 15 phút). Trang tự cập nhật khi xong.
- Kết nối API key: dán key vào ô rồi bấm "Lưu và kiểm tra". Key Claude tạo ở platform.claude.com, key OpenAI tạo ở platform.openai.com. Key được mã hóa khi lưu, trang chỉ hiện 4 ký tự cuối.
- Bảng "Việc nào chạy bằng model nào": chọn "Mặc định cho mọi việc", rồi đổi riêng từng việc nếu muốn (để "Theo mặc định" thì dùng lựa chọn chung). Cột "Thực tế khi bạn bấm chạy" cho biết với người đang xem thì việc đó sẽ chạy bằng gì. Bấm "Lưu".
- Mặc định mọi tài khoản đăng nhập app đều dùng được gói đăng ký đã kết nối. Nếu quản trị viên bật ô "Chỉ chủ tài khoản được dùng gói đăng ký" ở bảng chọn model thì chỉ việc do chủ tài khoản bấm chạy và lịch tự động mới dùng gói; người khác bấm chạy thì việc đó chạy bằng API key, không có API key thì việc báo lỗi "chỉ chủ tài khoản bấm chạy được".
- "Trợ lý hướng dẫn trong app" luôn chạy bằng API key vì câu trả lời phải hiện ra từng chữ ngay. Chưa có API key của Claude hay GPT thì nút "Hỏi trợ lý" không hiện.
- Ô "Khi gói đăng ký báo lỗi hoặc hết hạn mức, tự chạy lại bằng API key": bật thì việc không bị dừng nhưng lượt đó có tính tiền.
- Gói đăng ký không tính tiền theo lượt nên trang "Chi phí API" ghi 0 USD cho các lượt này, và không tính vào hạn mức tháng của project. Gói dùng chung hạn mức với việc chủ tài khoản dùng Claude hoặc ChatGPT hằng ngày; mỗi lượt chậm hơn API key vài giây đến vài chục giây.
- Chưa có kết nối AI nào: app vẫn chạy, các phần AI dùng mẫu soạn sẵn.
- Mỗi project có hạn mức API mỗi tháng (đặt ở Cài đặt). Vượt hạn mức thì các việc tốn phí dừng lại và báo lỗi hạn mức; lead tăng hạn mức ở Cài đặt nếu đồng ý chi thêm.
- Thiếu nguồn nào thì phần đó ghi "chưa chấm" hoặc cho nhập tay; các phần khác vẫn dùng bình thường.

# CÁCH HIỂU CÁC CON SỐ
- "Chưa chấm" nghĩa là chưa có dữ liệu, không phải điểm 0, và không kéo điểm chung xuống.
- "Độ phủ dữ liệu": phần trăm các mục có đủ dữ liệu để chấm. Độ phủ thấp thì điểm kém chắc chắn hơn.
- Tác động (cao, vừa, thấp) và công sức (nhỏ, vừa, lớn) dùng để xếp ưu tiên: tác động cao, công sức nhỏ làm trước.
- Mốc so sánh mạng xã hội: ưu tiên nhóm đối thủ cùng ngành, cùng khu vực do người dùng chọn; chưa có thì dùng mốc trung bình toàn cầu năm 2026 (mọi ngành), chỉ để định hướng.
- Ước tính lượt nhấp tăng thêm dựa trên tỷ lệ nhấp trung bình theo vị trí; là dự báo, không phải cam kết.
- Số liệu mạng xã hội là số công khai tại thời điểm quét; số nhập tay được ghi rõ nguồn.

# SỰ CỐ THƯỜNG GẶP
- Bấm nút mà chưa thấy kết quả: việc đang chạy nền. Xem dòng báo ngay dưới tiêu đề trang, hoặc "Nhật ký" (/p/ID/log). Đừng bấm nhiều lần.
- Việc đứng ở "chờ" lâu: đang có việc khác chạy trước. Nếu quá 15 phút không đổi, báo quản trị viên.
- Việc báo lỗi: mở "Nhật ký" (/p/ID/log), lọc "Bị lỗi", đọc lời giải thích và bấm "Chạy lại". Lỗi lặp lại thì gửi nội dung lỗi cho quản trị viên.
- Báo "Việc chưa được lead duyệt": duyệt việc đó ở thẻ "Chờ duyệt" trong "Đề xuất và lộ trình" trước.
- Không có số mạng xã hội tự động: ScrapeCreators chưa kết nối, hoặc kênh để riêng tư hay đã đổi tên. Nhập số tay ở Bước 1 rồi quét lại.
- Không tìm thấy kênh nào từ website: website của khách không gắn link mạng xã hội. Dán đường dẫn kênh vào ô "Thêm kênh".
- Search Console chưa có số hoặc "Tìm cơ hội" ra 0: property mới cần vài ngày đến vài tuần mới đủ số liệu.
- Từ khóa không có lượt tìm, không đo được thứ hạng: DataForSEO chưa kết nối hoặc hết hạn mức.
- Proposal thiếu mục mạng xã hội: chưa quét thương hiệu. Quét xong thì tạo proposal mới.
- Trang bìa proposal thiếu logo hoặc người lập: điền ở "Thông tin agency".
- Sửa proposal xong không thấy đổi trong file: phải bấm "Lưu và xuất lại file" và chờ file mới.
- Không đăng nhập được: email chưa được thêm ở "Người dùng"; nhờ quản trị viên thêm.

# GIỚI HẠN CỦA TOOL (nói thật khi được hỏi)
- Chưa có: proposal tiếng Anh, theo dõi nhắc tên thương hiệu và cảm xúc trên mạng, hiện diện trong câu trả lời của AI (ChatGPT, Gemini), gợi ý link nội bộ tự động, so khoảng trống backlink với đối thủ, biểu đồ trong proposal, tự đăng bài lên mạng xã hội.
- Tool không tự sửa website của khách và không tự gửi tin nhắn cho khách: tool tạo tài liệu và tin nhắn mẫu, người dùng gửi.
- Zalo OA không lấy số tự động được.
`.trim();
