# 拾光本地笔记本

这是按产品设计和阶段性里程碑实现的本地软件工程。`demo/` 只保留视觉参考，不参与运行。

## 启动

```powershell
python app/server.py --workspace .local-workspace
```

然后打开 `http://127.0.0.1:8765`。

可以用 `--workspace` 指定任意本地笔记库目录。启动后会创建 `manifest.json`、`index.sqlite`、`notes/`、`attachments/`、`drafts/` 和 `trash/`。

## 当前阶段

M0 和 M1 已落地，包含工作区初始化、SQLite 迁移、笔记本和笔记基础 CRUD、Markdown 文件原子保存、搜索索引、草稿保存、回收站、附件、导入导出和 ZIP 备份恢复基础能力。

## 测试

```powershell
python -m unittest discover -s app/tests -p 'test_*.py' -v
```
