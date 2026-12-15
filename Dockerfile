# 使用Node.js官方镜像作为基础镜像
FROM node:22.1.0

# 设置环境变量
# ENV DOCKER yes

# 设置工作目录
WORKDIR /app

# 将应用的依赖文件复制到工作目录
COPY package*.json ./

#设置registry为淘宝镜像
RUN npm set registry https://registry.npmmirror.com

# 安装应用的所有依赖（node-json-db 已在 package.json 中锁定精确版本）
RUN npm install

# 复制应用源代码到工作目录
COPY . .

# 暴露应用的端口
EXPOSE 3009

# 环境变量
ENV NODE_ENV=production
ENV VIPS_CONCURRENCY=2
ENV VIPS_DISC_THRESHOLD=10m
ENV VIPS_BLOCK_UNTRUSTED=TRUE
ENV VIPS_DISC_MAX=200m

# 运行应用
CMD ["npm", "start"]