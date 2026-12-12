// 临时工具：清除历史文件元数据里的 UploadIP / UploadAddress（仅适用于 KV 存储）
// 放到 functions/api/manage/cleanip.js
//   访问 /api/manage/cleanip          预览，不修改任何数据
//   访问 /api/manage/cleanip?apply=1  真正清理（每次最多处理 15 个文件，刷新页面继续）
//   可选 &n=50 调大每次处理数量（免费版 Cloudflare 有请求次数限制，不建议超过 20）
// 用完请删除此文件。

export async function onRequest(context) {
    const { env, request } = context;
    const kv = env.img_url;
    if (!kv) {
        return text('未找到 KV 绑定 img_url，这个工具只适用于 KV 存储', 500);
    }

    const url = new URL(request.url);
    const apply = url.searchParams.get('apply') === '1';
    const limit = Math.min(Math.max(parseInt(url.searchParams.get('n')) || 15, 1), 400);

    // 扫描所有键，统计需要清理的文件
    const targets = [];
    let total = 0;
    let cursor;
    do {
        const page = await kv.list({ limit: 1000, cursor });
        for (const k of page.keys) {
            const m = k.metadata;
            if (k.name.startsWith('manage@') || !m || !(m.UploadIP || m.UploadAddress)) continue;
            total++;
            if (apply && targets.length < limit) targets.push(k);
        }
        cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);

    // 清理：重新读取值和元数据，去掉 IP 字段后原样写回
    let done = 0;
    for (const k of targets) {
        const { value, metadata } = await kv.getWithMetadata(k.name, { type: 'arrayBuffer' });
        if (!metadata) continue;
        delete metadata.UploadIP;
        delete metadata.UploadAddress;
        const options = { metadata };
        if (k.expiration) options.expiration = k.expiration;
        await kv.put(k.name, value && value.byteLength ? value : '', options);
        done++;
    }

    if (!apply) {
        return text(
            [
                '预览模式，没有修改任何数据。',
                `需要清理的文件：${total} 个`,
                '确认后，在网址末尾加上 ?apply=1 再访问，开始清理。',
            ].join('\n')
        );
    }

    const left = total - done;
    return text(
        [
            `本次已清理：${done} 个文件`,
            `还需清理：约 ${left} 个`,
            left > 0
                ? '请刷新本页继续，直到“还需清理”为 0（如果数字没变化，等一分钟再刷新）。'
                : '全部完成！请重建索引，并删除 cleanip.js 这个文件。',
        ].join('\n')
    );
}

function text(body, status = 200) {
    return new Response(body, {
        status,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
}
