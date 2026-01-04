const mongoose = require('mongoose');

const newsSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true
  },
  content: {
    type: String,
    required: true
  },
  shortDescription: {
    type: String,
    required: true,
    maxlength: 200
  },
  imageUrl: {
    type: String,
    default: ''
  },
  imageUrls: {
    type: [String],
    default: []
  },
  author: {
    type: String,
    default: 'Администрация школы'
  },
  authorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  category: {
    type: String,
    enum: ['Объявления', 'События', 'Достижения', 'Образование', 'Спорт', 'Другое'],
    default: 'Объявления'
  },
  views: {
    type: Number,
    default: 0
  },
  isPublished: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('News', newsSchema);

