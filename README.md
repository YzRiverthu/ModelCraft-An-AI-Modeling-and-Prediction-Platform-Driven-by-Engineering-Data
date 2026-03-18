#ModelCraft：An-AI-Modeling-and-Prediction-Platform-Driven-by-Engineering-Data

基于需求文档 v2.0 的 Web 智能模型预测平台，支持数据分析、模型训练与预测、知识库管理、AI 智能助手。

## 功能模块

- **数据分析**：创建/编辑/删除分析卡片，上传图片，展示图表与说明
- **模型训练**：上传 CSV/Excel 数据，选择特征与目标，选择模型（线性回归、随机森林、XGBoost、MLP 等），后台训练并保存为模型卡片
- **我的模型**：查看已保存模型，单条预测、批量预测（上传 CSV 下载结果）
- **知识库**：多项目管理，上传 PDF/TXT，TF-IDF 检索
- **智能助手**：自由对话与 RAG 知识库问答（需配置 LLM API）

## 环境要求

- Python 3.10+
- 建议 8GB+ 内存

## 如何启动前后端

本项目的**前端由后端统一提供**（FastAPI 托管静态资源），只需启动一个服务即可同时使用前端页面和 API。

### 1. 进入项目目录

```bash
cd ML_workflow_system
```

（若当前已在项目根目录 `ML_workflow_system` 下，可省略此步。）

### 2. 安装依赖

```bash
pip install -r requirements.txt
```

### 3. 启动服务（同时启动前端与后端）

```bash
python -m server.main
```

或使用 uvicorn 指定端口：

```bash
uvicorn server.main:app --host 0.0.0.0 --port 8000 --reload
```

- `--host 0.0.0.0`：允许局域网访问  
- `--port 8000`：端口号，可改为其他端口  
- `--reload`：代码变更时自动重载（开发时建议加上）

### 4. 访问应用

- **前端页面**：在浏览器中打开 [http://localhost:8000](http://localhost:8000)
- **API 文档**：[http://localhost:8000/docs](http://localhost:8000/docs)

## 环境变量（可选）

```bash
# 智能助手（OpenAI 兼容 API）
export LLM_API_KEY="your-api-key"
export LLM_BASE_URL="https://api.openai.com/v1"
export LLM_MODEL="gpt-3.5-turbo"
```

## 数据规范

- 训练数据：CSV 或 Excel，第一行为列名，建议 ≥100 行，无空值
- 预测批量文件：仅需包含与训练时相同的输入特征列

## 目录说明

- `server/` 后端 FastAPI 代码
- `static/` 前端 HTML/CSS/JS
- `tasks/` 训练任务目录（按 task_uuid）
- `models/` 已保存模型（按 model_uuid）
- `knowledge/` 知识库项目与文档
- `data/` 分析卡片存储
