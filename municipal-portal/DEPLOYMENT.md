# Municipal Portal - Deployment Guide

## 🚀 Quick Start with Docker

### Prerequisites
- Docker and Docker Compose
- Git

### 1. Clone and Setup
```bash
git clone <repository-url>
cd municipal-portal
```

### 2. Environment Configuration
```bash
# Copy environment files
cp backend/env.example backend/.env
cp frontend/env.example frontend/.env

# Edit the configuration files with your settings
nano backend/.env
nano frontend/.env
```

### 3. Start Services
```bash
# Start all services
docker-compose up -d

# Check service status
docker-compose ps

# View logs
docker-compose logs -f
```

### 4. Initialize Database
```bash
# Run database migrations
docker-compose exec backend npx prisma migrate dev

# Seed the database
docker-compose exec backend npm run db:seed
```

### 5. Access the Application
- **Frontend**: http://localhost:3000
- **Backend API**: http://localhost:5000
- **Database**: localhost:5432

## 🔧 Manual Installation

### Backend Setup

#### Prerequisites
- Node.js 18+
- PostgreSQL 14+
- npm or yarn

#### Installation
```bash
cd backend

# Install dependencies
npm install

# Setup environment
cp env.example .env
# Edit .env with your configuration

# Setup database
npm run db:generate
npm run db:migrate
npm run db:seed

# Start development server
npm run dev

# Or start production server
npm start
```

### Frontend Setup

#### Prerequisites
- Node.js 18+
- npm or yarn

#### Installation
```bash
cd frontend

# Install dependencies
npm install

# Setup environment
cp env.example .env
# Edit .env with your configuration

# Start development server
npm start

# Build for production
npm run build
```

## 🌐 Production Deployment

### Environment Variables

#### Backend (.env)
```env
NODE_ENV=production
PORT=5000
DATABASE_URL=postgresql://user:password@host:5432/municipal_portal
JWT_SECRET=your-super-secure-jwt-secret
JWT_REFRESH_SECRET=your-super-secure-refresh-secret
CORS_ORIGIN=https://your-domain.com
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USER=your-email@gmail.com
EMAIL_PASS=your-app-password
CLOUDINARY_CLOUD_NAME=your-cloudinary-name
CLOUDINARY_API_KEY=your-cloudinary-api-key
CLOUDINARY_API_SECRET=your-cloudinary-api-secret
```

#### Frontend (.env)
```env
REACT_APP_API_URL=https://api.your-domain.com/api
REACT_APP_WS_URL=https://api.your-domain.com
```

### SSL/HTTPS Setup

1. **Obtain SSL Certificates**
   ```bash
   # Using Let's Encrypt
   certbot certonly --standalone -d your-domain.com
   ```

2. **Configure Nginx**
   ```nginx
   server {
       listen 443 ssl http2;
       server_name your-domain.com;
       
       ssl_certificate /etc/letsencrypt/live/your-domain.com/fullchain.pem;
       ssl_certificate_key /etc/letsencrypt/live/your-domain.com/privkey.pem;
       
       # SSL configuration
       ssl_protocols TLSv1.2 TLSv1.3;
       ssl_ciphers ECDHE-RSA-AES256-GCM-SHA512:DHE-RSA-AES256-GCM-SHA512;
       ssl_prefer_server_ciphers off;
       
       # Redirect HTTP to HTTPS
       location / {
           proxy_pass http://frontend:3000;
       }
   }
   
   server {
       listen 80;
       server_name your-domain.com;
       return 301 https://$server_name$request_uri;
   }
   ```

### Database Setup

1. **Production Database**
   ```sql
   CREATE DATABASE municipal_portal;
   CREATE USER municipal_user WITH PASSWORD 'secure_password';
   GRANT ALL PRIVILEGES ON DATABASE municipal_portal TO municipal_user;
   ```

2. **Run Migrations**
   ```bash
   npm run db:migrate
   npm run db:seed
   ```

### Monitoring and Logging

1. **Health Checks**
   ```bash
   # Backend health check
   curl http://localhost:5000/health
   
   # Frontend health check
   curl http://localhost:3000
   ```

2. **Log Management**
   ```bash
   # View application logs
   docker-compose logs -f backend
   
   # View error logs
   tail -f backend/logs/error.log
   ```

### Security Considerations

1. **Firewall Configuration**
   ```bash
   # Allow only necessary ports
   ufw allow 22    # SSH
   ufw allow 80    # HTTP
   ufw allow 443   # HTTPS
   ufw enable
   ```

2. **Database Security**
   - Use strong passwords
   - Enable SSL connections
   - Restrict network access
   - Regular backups

3. **Application Security**
   - Keep dependencies updated
   - Use environment variables for secrets
   - Enable rate limiting
   - Regular security audits

### Backup Strategy

1. **Database Backup**
   ```bash
   # Daily backup script
   pg_dump municipal_portal > backup_$(date +%Y%m%d).sql
   
   # Restore from backup
   psql municipal_portal < backup_20231201.sql
   ```

2. **File Backup**
   ```bash
   # Backup uploaded files
   tar -czf files_backup_$(date +%Y%m%d).tar.gz /path/to/uploads
   ```

### Performance Optimization

1. **Database Optimization**
   - Add indexes for frequently queried columns
   - Regular VACUUM and ANALYZE
   - Connection pooling

2. **Application Optimization**
   - Enable gzip compression
   - Use CDN for static assets
   - Implement caching strategies

### Scaling

1. **Horizontal Scaling**
   ```yaml
   # docker-compose.prod.yml
   services:
     backend:
       deploy:
         replicas: 3
     frontend:
       deploy:
         replicas: 2
   ```

2. **Load Balancing**
   - Use Nginx or HAProxy
   - Configure sticky sessions if needed
   - Monitor resource usage

### Troubleshooting

#### Common Issues

1. **Database Connection Issues**
   ```bash
   # Check database connectivity
   docker-compose exec backend npx prisma db push
   ```

2. **Permission Issues**
   ```bash
   # Fix file permissions
   sudo chown -R $USER:$USER .
   ```

3. **Port Conflicts**
   ```bash
   # Check port usage
   netstat -tulpn | grep :5000
   ```

#### Logs and Debugging
```bash
# Application logs
docker-compose logs backend
docker-compose logs frontend

# Database logs
docker-compose logs postgres

# System logs
journalctl -u docker
```

## 📊 Monitoring

### Application Metrics
- Response times
- Error rates
- User activity
- Database performance

### Infrastructure Metrics
- CPU usage
- Memory usage
- Disk space
- Network traffic

### Alerting
- Set up alerts for critical errors
- Monitor disk space and memory usage
- Track application performance metrics

## 🔄 Updates and Maintenance

### Application Updates
```bash
# Pull latest changes
git pull origin main

# Update dependencies
npm update

# Rebuild and restart
docker-compose down
docker-compose up -d --build
```

### Database Migrations
```bash
# Run new migrations
docker-compose exec backend npx prisma migrate deploy
```

### Regular Maintenance
- Weekly security updates
- Monthly dependency updates
- Quarterly security audits
- Regular backup verification
