# 拾光本地笔记本

这是按产品设计和阶段性里程碑实现的本地软件工程。`demo/` 只保留视觉参考，不参与运行。

## 启动

```powershell
powershell -ExecutionPolicy Bypass -File app/run.ps1
```

也可以直接运行服务：

```powershell
python app/server.py --workspace .local-workspace
```

然后打开 `http://127.0.0.1:8765`。

可以用 `--workspace` 指定任意本地笔记库目录。启动后会创建 `manifest.json`、`index.sqlite`、`notes/`、`attachments/`、`drafts/` 和 `trash/`。

## 当前阶段

M0 到 M5 的核心链路已经落地。当前进入 M6 稳定性验证，包含异常写入、损坏备份、重复打开和发布入口检查。验收记录见 [本地笔记本MVP验收记录.md](../docs/本地笔记本MVP验收记录.md)。

## 测试

```powershell
.\tests\run_all.ps1
```
