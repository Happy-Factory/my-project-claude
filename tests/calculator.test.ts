import { add, divide, multiply, subtract } from '../src/calculator';

describe('calculator', () => {
  describe('add', () => {
    it('adds two positive numbers', () => {
      expect(add(2, 3)).toBe(5);
    });
  });

  describe('subtract', () => {
    it('subtracts the second number from the first', () => {
      expect(subtract(5, 3)).toBe(2);
    });
  });

  describe('multiply', () => {
    it('multiplies two numbers', () => {
      expect(multiply(4, 3)).toBe(12);
    });
  });

  describe('divide', () => {
    it('divides the first number by the second', () => {
      expect(divide(6, 3)).toBe(2);
    });

    it('throws when dividing by zero', () => {
      expect(() => divide(1, 0)).toThrow('Cannot divide by zero');
    });
  });
});
