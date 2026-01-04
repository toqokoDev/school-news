const jwt = require('jsonwebtoken');
const User = require('../models/User');

module.exports = async (req, res, next) => {
  try {
    // Получаем токен из разных источников
    const authHeader = req.header('Authorization');
    const tokenFromHeader = authHeader?.startsWith('Bearer ') ? authHeader.replace('Bearer ', '') : null;
    const tokenFromCookie = req.cookies?.token;
    const tokenFromQuery = req.query.token;
    
    const token = tokenFromHeader || tokenFromCookie || tokenFromQuery;

    if (!token) {
      // Если это запрос на рендеринг страницы, редиректим на страницу входа
      if (req.accepts('html')) {
        return res.redirect('/admin');
      }
      // Для API запросов возвращаем JSON
      return res.status(401).json({ error: 'Доступ запрещен. Требуется авторизация.' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
    const user = await User.findById(decoded.userId);
    
    if (!user) {
      if (req.accepts('html')) {
        return res.redirect('/admin');
      }
      return res.status(401).json({ error: 'Пользователь не найден' });
    }

    req.user = user;
    next();
  } catch (error) {
    if (req.accepts('html')) {
      return res.redirect('/admin');
    }
    res.status(401).json({ error: 'Недействительный токен' });
  }
};

