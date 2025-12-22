# AI Driven Financial Recovery Debt Optimization System

## Project Overview
This project is an AI-driven system designed to optimize financial recovery and debt management. It consists of a React frontend, a Node.js/Express backend (connecting to MongoDB), and a Flask microservice for AI features.

## Prerequisites
- Node.js (v18+)
- Python (v3.8+)
- MongoDB (Running locally on port 27017)

## Environment Setup
Create `.env` files in the respective directories using the templates below.

### Frontend (`./.env`)
```env
VITE_API_BASE_URL=http://localhost:3001/api
VITE_FLASK_API_URL=http://localhost:5000
```

### Backend (`./backend/.env`)
```env
MONGODB_URI=mongodb://localhost:27017/financial_recovery
DB_NAME=financial_recovery
JWT_SECRET=your-super-secret-jwt-key-change-this-in-production
PORT=3001
CORS_ORIGIN=http://localhost:8080
```

### Flask Service (`./virtual-cfo-flask/.env`)
```env
# Google Generative AI API Key (Required for AI features)
GOOGLE_API_KEY=your-google-api-key-here
SECRET_KEY=your-flask-secret-key-change-this-in-production
FLASK_HOST=0.0.0.0
FLASK_PORT=5000
FLASK_DEBUG=True
CORS_ORIGIN=http://localhost:8080
MAX_UPLOAD_SIZE=10485760
UPLOAD_FOLDER=uploads
```

## Running the Project

### Frontend
```bash
npm install
npm run dev
```

### Backend
```bash
cd backend
npm install
npm run dev
```

### Flask Service
```bash
cd virtual-cfo-flask
python -m venv venv
# Windows
.\venv\Scripts\activate
# Mac/Linux
source venv/bin/activate
pip install -r requirements.txt
python app.py
```
