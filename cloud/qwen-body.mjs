// 自配与托管共用请求格式，浏览器端不引入服务端配置。
// OCR 使用单条 user 消息，图像在前、提取指令与 JSON 字段约定在后。
// https://help.aliyun.com/zh/model-studio/qwen-vl-ocr
export function configure(body, task) {
    if (body.model !== 'qwen-vl-ocr') {
        body.enable_thinking = task === 'grade' || task === 'handwriting'
        return
    }
    const [system, user] = body.messages
    const [instruction, image] = user.content
    body.messages = [
        {
            role: 'user',
            content: [
                image,
                {
                    type: 'text',
                    text: system.content + instruction.text,
                },
            ],
        },
    ]
}
